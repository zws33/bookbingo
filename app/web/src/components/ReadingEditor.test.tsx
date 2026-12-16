import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { render } from '../testing/test-utils';
import { makeReading, TILE, TILE_CATALOG } from '../testing/fixtures';
import type { Reading } from '../types/schemas';
import { ReadingEditor } from './ReadingEditor';

// TileSelector reads the catalog through a callable when given no options.
// Both selectors here are given one, but the import still reaches Firebase.
vi.mock('../hooks/useTileCatalog', async () => ({
  useTileCatalog: (await import('../testing/fixtures')).tileCatalogStub,
}));
vi.mock('../data/readings', () => ({
  replaceEligibleTags: vi.fn(),
  replaceScoringTags: vi.fn(),
  moveFreebie: vi.fn(),
  deleteReading: vi.fn(),
  setReadingCompletion: vi.fn(),
}));

import {
  deleteReading,
  moveFreebie,
  replaceEligibleTags,
  replaceScoringTags,
  setReadingCompletion,
} from '../data/readings';

const eligibleMock = vi.mocked(replaceEligibleTags);
const scoringMock = vi.mocked(replaceScoringTags);
const freebieMock = vi.mocked(moveFreebie);
const completionMock = vi.mocked(setReadingCompletion);
const deleteMock = vi.mocked(deleteReading);

// Call order across the three writes is the contract a trigger enforces, so the
// assertions read it from one shared log rather than per-mock call counts.
const calls: string[] = [];

beforeEach(() => {
  calls.length = 0;
  for (const [name, mock] of [
    ['eligible', eligibleMock],
    ['scoring', scoringMock],
    ['freebie', freebieMock],
    ['completion', completionMock],
  ] as const) {
    mock.mockReset();
    mock.mockImplementation((async () => {
      calls.push(name);
      return makeReading();
    }) as never);
  }
  deleteMock.mockReset();
  deleteMock.mockResolvedValue(undefined as never);
});

function renderEditor(overrides: Partial<Reading> = {}, tagCap = 3) {
  const onClose = vi.fn();
  const onSaved = vi.fn();
  const reading = makeReading({
    eligibleTagIds: [TILE.series.id, TILE.long.id],
    scoringTagIds: [TILE.series.id],
    tagBudget: 2,
    ...overrides,
  });
  render(
    <ReadingEditor
      challengeId="ch-1"
      reading={reading}
      tags={TILE_CATALOG}
      tagCap={tagCap}
      onClose={onClose}
      onSaved={onSaved}
    />,
  );
  return { user: userEvent.setup(), onClose, onSaved, reading };
}

const save = () => screen.getByRole('button', { name: /save changes/i });

// Tile names carry regex metacharacters ("1000+ pages"), so a name is matched
// literally rather than compiled as written.
const exactly = (name: string) =>
  new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');

const tile = (name: string, within: 'eligible' | 'counting') => {
  const all = screen.getAllByRole('button', { name: exactly(name) });
  // The eligible selector renders first, so the counting copy is the second.
  return within === 'eligible' ? all[0]! : all[1]!;
};

describe('ReadingEditor counting set', () => {
  it('offers only tiles that are eligible', () => {
    renderEditor();

    // Two sections: four catalog tiles above, the two eligible ones below.
    expect(
      screen.getAllByRole('button', {
        name: new RegExp(TILE.series.name, 'i'),
      }),
    ).toHaveLength(2);
    expect(
      screen.getAllByRole('button', { name: new RegExp(TILE.short.name, 'i') }),
    ).toHaveLength(1);
  });

  it('counts against the eligible set when it is smaller than the cap', () => {
    renderEditor({
      eligibleTagIds: [TILE.series.id],
      scoringTagIds: [TILE.series.id],
    });

    expect(screen.getByText('1 of 1 counting')).toBeInTheDocument();
  });

  it('reports the freebie as uncapped', () => {
    renderEditor({ isFreebie: true });

    expect(screen.getByText('1 counting (unlimited)')).toBeInTheDocument();
  });
});

describe('ReadingEditor eligible set', () => {
  it('drops a counting tile when it stops being eligible, and says so', async () => {
    const { user } = renderEditor();

    await user.click(tile(TILE.series.name, 'eligible'));

    expect(
      screen.getByText(`${TILE.series.name} stopped counting.`),
    ).toBeInTheDocument();
    expect(screen.getByText('0 of 1 counting')).toBeInTheDocument();
  });
});

describe('ReadingEditor saving', () => {
  it('writes the eligible set before the counting set', async () => {
    const { user } = renderEditor();

    await user.click(tile(TILE.long.name, 'counting'));
    await user.click(tile(TILE.short.name, 'eligible'));
    await user.click(save());

    await waitFor(() => expect(calls).toEqual(['eligible', 'scoring']));
  });

  it('skips the set that did not change', async () => {
    const { user } = renderEditor();

    await user.click(tile(TILE.long.name, 'counting'));
    await user.click(save());

    await waitFor(() => expect(calls).toEqual(['scoring']));
    expect(eligibleMock).not.toHaveBeenCalled();
  });

  it('writes nothing when nothing changed', async () => {
    const { user, onClose } = renderEditor();

    await user.click(save());

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(calls).toEqual([]);
  });

  // The cap trigger fires on the tag write, so the exemption has to be in place
  // before a selection that needs it and still in place while one is given up.
  it('takes the freebie before writing tags', async () => {
    const { user } = renderEditor();

    await user.click(screen.getByRole('checkbox', { name: /freebie/i }));
    await user.click(tile(TILE.long.name, 'counting'));
    await user.click(save());

    await waitFor(() => expect(calls).toEqual(['freebie', 'scoring']));
    expect(freebieMock).toHaveBeenCalledWith({
      challengeId: 'ch-1',
      readingId: 'reading-1',
    });
  });

  it('gives the freebie up after writing tags', async () => {
    const { user } = renderEditor({ isFreebie: true });

    await user.click(screen.getByRole('checkbox', { name: /freebie/i }));
    await user.click(tile(TILE.long.name, 'counting'));
    await user.click(save());

    await waitFor(() => expect(calls).toEqual(['scoring', 'freebie']));
    expect(freebieMock).toHaveBeenCalledWith({
      challengeId: 'ch-1',
      readingId: null,
    });
  });

  it('keeps the dialog open and shows why when a write is refused', async () => {
    scoringMock.mockRejectedValue(new Error('Too many tiles for this book'));
    const { user, onClose, onSaved } = renderEditor();

    await user.click(tile(TILE.long.name, 'counting'));
    await user.click(save());

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Too many tiles for this book',
    );
    expect(onClose).not.toHaveBeenCalled();
    expect(onSaved).not.toHaveBeenCalled();
  });
});

describe('ReadingEditor completion', () => {
  const readCheckbox = () =>
    screen.getByRole('checkbox', { name: /i have read this book/i });

  it('hides the counting set on a planned book', () => {
    renderEditor({ readAt: undefined, scoringTagIds: [] });

    expect(readCheckbox()).not.toBeChecked();
    expect(screen.queryByText(/counting for score/i)).toBeNull();
  });

  it('offers the counting set once the book is marked read', async () => {
    const { user } = renderEditor({ readAt: undefined, scoringTagIds: [] });

    await user.click(readCheckbox());

    expect(screen.getByText(/counting for score/i)).toBeInTheDocument();
  });

  // The server refuses a claim on an unread book, so reading it is recorded
  // first; giving a claim up is recorded before un-reading it.
  it('marks the book read before writing tags', async () => {
    const { user } = renderEditor({ readAt: undefined, scoringTagIds: [] });

    await user.click(readCheckbox());
    await user.click(tile(TILE.series.name, 'counting'));
    await user.click(save());

    await waitFor(() => expect(calls).toEqual(['completion', 'scoring']));
    expect(completionMock).toHaveBeenCalledWith({
      challengeId: 'ch-1',
      readingId: 'reading-1',
      completed: true,
    });
  });

  it('clears the claim before marking the book unread', async () => {
    const { user } = renderEditor();

    await user.click(readCheckbox());
    await user.click(save());

    await waitFor(() => expect(calls).toEqual(['scoring', 'completion']));
    expect(completionMock).toHaveBeenCalledWith({
      challengeId: 'ch-1',
      readingId: 'reading-1',
      completed: false,
    });
  });

  it('says which tiles stopped counting when the book goes back to planned', async () => {
    const { user } = renderEditor();

    await user.click(readCheckbox());

    expect(
      screen.getByText(`${TILE.series.name} stopped counting.`),
    ).toBeInTheDocument();
  });
});

describe('ReadingEditor delete', () => {
  it('deletes only after the confirmation', async () => {
    const { user, onClose } = renderEditor();

    await user.click(screen.getByRole('button', { name: /delete book/i }));
    expect(deleteMock).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Delete' }));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(deleteMock).toHaveBeenCalledWith({
      challengeId: 'ch-1',
      readingId: 'reading-1',
    });
  });
});
