import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { render } from '../testing/test-utils';
import { makeBook, makeReading, TILE } from '../testing/fixtures';
import { BookList } from './BookList';

// Mock only the I/O seams: the reading writes, and the two hooks that fetch
// through callables. BookList is otherwise props-driven (readings are passed
// in), so nothing else needs stubbing. We assert the contract each call must
// satisfy.
vi.mock('../data/readings', () => ({
  deleteReading: vi.fn(),
}));

vi.mock('../hooks/useTileCatalog', async () => ({
  useTileCatalog: (await import('../testing/fixtures')).tileCatalogStub,
}));

import { deleteReading } from '../data/readings';

const deleteReadingMock = vi.mocked(deleteReading);

// Readings arrive with their book already joined, so the list needs no book
// lookup of its own.
const READING = makeReading({
  book: makeBook({ title: 'Dune', author: 'Frank Herbert' }),
  scoringTagIds: [TILE.series.id],
});

function renderBookList() {
  const user = userEvent.setup();
  render(
    <BookList
      challengeId="challenge-1"
      userId="user-1"
      readings={[READING]}
      loading={false}
    />,
  );
  return { user };
}

const detailDialog = () => screen.getByRole('dialog');

// BookList resolves tag ids to names for its cards and rows, because the badge
// itself is presentational.
describe('BookList tile names', () => {
  it('renders the tag name rather than its stored id', () => {
    renderBookList();

    expect(screen.getByText(TILE.series.name)).toBeInTheDocument();
    expect(screen.queryByText(TILE.series.id)).not.toBeInTheDocument();
  });
});

describe('BookList detail dialog', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    deleteReadingMock.mockResolvedValue(undefined);
  });

  it('shows the book as read-only, with no tile editor', async () => {
    const { user } = renderBookList();

    await user.click(await screen.findByRole('button', { name: /Dune/ }));

    const dialog = detailDialog();
    expect(within(dialog).getByText('Dune')).toBeInTheDocument();
    expect(within(dialog).getByText('Frank Herbert')).toBeInTheDocument();
    expect(
      within(dialog).queryByRole('button', { name: /save/i }),
    ).not.toBeInTheDocument();
    expect(
      within(dialog).queryByRole('button', { name: 'unfinished reread' }),
    ).not.toBeInTheDocument();
  });

  it('deletes the reading after confirming in the alert dialog', async () => {
    const { user } = renderBookList();

    await user.click(await screen.findByRole('button', { name: /Dune/ }));
    await user.click(
      screen.getByRole('button', { name: /delete this reading/i }),
    );
    // Confirmation is a distinct dialog with an exact "Delete" action.
    await user.click(screen.getByRole('button', { name: 'Delete' }));

    await waitFor(() => {
      expect(deleteReadingMock).toHaveBeenCalledWith({
        challengeId: 'challenge-1',
        readingId: 'reading-1',
      });
    });
  });
});

describe('BookList view modes', () => {
  it('marks a freebie in both card and list view', async () => {
    const user = userEvent.setup();
    render(
      <BookList
        challengeId="challenge-1"
        userId="user-1"
        readings={[
          makeReading({ book: makeBook({ title: 'Dune' }), isFreebie: true }),
        ]}
        loading={false}
      />,
    );

    expect(screen.getByTitle('Freebie')).toBeInTheDocument();

    await user.click(screen.getByLabelText('List view'));

    expect(screen.getByTitle('Freebie')).toBeInTheDocument();
  });
});

describe('BookList keyboard access', () => {
  it('keeps the title a heading in card view', () => {
    renderBookList();

    expect(screen.getByRole('heading', { name: 'Dune' })).toBeVisible();
  });

  for (const view of ['Card view', 'List view']) {
    for (const key of ['{Enter}', ' ']) {
      it(`opens a book with ${key === ' ' ? 'Space' : 'Enter'} in ${view}`, async () => {
        const { user } = renderBookList();
        await user.click(screen.getByRole('radio', { name: view }));

        screen.getByRole('button', { name: 'Dune' }).focus();
        await user.keyboard(key);

        expect(screen.getByRole('dialog', { name: 'Dune' })).toBeVisible();
      });
    }
  }
});
