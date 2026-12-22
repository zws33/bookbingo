import { describe, expect, it, vi, beforeEach } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderInChallenge } from '../testing/challenge-utils';
import { makeSummary } from '../testing/challengeFixtures';
import { makeReading, makeWorkspace, TILE } from '../testing/fixtures';
import type { ChallengeStatus } from '../types/challenges';
import { MyBooksPage } from './MyBooksPage';

vi.mock('../data/readings', () => ({
  listReadings: vi.fn(),
  createReading: vi.fn(),
  deleteReading: vi.fn(),
  replaceEligibleTags: vi.fn(),
  replaceScoringTags: vi.fn(),
  moveFreebie: vi.fn(),
}));
vi.mock('../data/workspace', () => ({ getWorkspace: vi.fn() }));
vi.mock('../data/optimizer', () => ({
  recommendTagPlan: vi.fn(),
  applyTagPlan: vi.fn(),
}));
vi.mock('../data/boardConfig', () => ({ getBoardConfig: vi.fn() }));
vi.mock('../data/score', () => ({ getScore: vi.fn() }));
// Both reach `lib/firebase`, which throws without a Firebase config. CI's
// verify job supplies none, so an unmocked path here fails there and not here.
vi.mock('../lib/bookSearch', () => ({
  searchBooks: vi.fn(),
  resolveBook: vi.fn(),
  lookupBookByIsbn: vi.fn(),
}));
vi.mock('../lib/createManualBook', () => ({ createManualBook: vi.fn() }));

import { getBoardConfig } from '../data/boardConfig';
import { recommendTagPlan } from '../data/optimizer';
import { getWorkspace } from '../data/workspace';

const getWorkspaceMock = vi.mocked(getWorkspace);
const getBoardConfigMock = vi.mocked(getBoardConfig);
const recommendMock = vi.mocked(recommendTagPlan);

beforeEach(() => {
  getWorkspaceMock.mockReset();
  getWorkspaceMock.mockResolvedValue(makeWorkspace());
  getBoardConfigMock.mockReset();
  getBoardConfigMock.mockResolvedValue({ tiles: [], maxTilesPerBook: 3 });
  recommendMock.mockReset();
});

function renderAt(status: ChallengeStatus, route = '/c/ch-1') {
  const summary = makeSummary({ id: 'ch-1', status });
  return renderInChallenge(<MyBooksPage userId="user-1" />, {
    route,
    path: '/c/:challengeId',
    challenges: [summary],
    active: summary,
  });
}

const addButton = () => screen.queryByRole('button', { name: 'Add book' });
const suggestButton = () =>
  screen.queryByRole('button', { name: /suggest tiles/i });

describe('MyBooksPage score card', () => {
  // Readings and score arrive in one workspace call, so a failure takes both.
  it('shows an error in place of the list when the workspace fails', async () => {
    getWorkspaceMock.mockRejectedValue(new Error('functions/unavailable'));

    renderAt('active');

    expect(await screen.findByText(/functions\/unavailable/)).toBeVisible();
    expect(screen.queryByText('Bingo Score')).toBeNull();
    expect(screen.queryByText(/Le Guin/)).toBeNull();
  });

  it('hides the card until the workspace arrives', async () => {
    getWorkspaceMock.mockReturnValue(new Promise(() => {}));

    renderAt('active');

    expect(screen.queryByText('Bingo Score')).toBeNull();
  });

  it('renders the card once the workspace arrives', async () => {
    renderAt('active');

    expect(await screen.findByText('Bingo Score')).toBeVisible();
  });
});

describe('MyBooksPage write affordances', () => {
  it('offers the add button in an active challenge', async () => {
    renderAt('active');

    expect(
      await screen.findByRole('button', { name: 'Add book' }),
    ).toBeVisible();
  });

  for (const status of ['draft', 'complete'] as const) {
    it(`hides the add button in a ${status} challenge`, async () => {
      renderAt(status);

      await screen.findByText(/Le Guin/);
      expect(addButton()).toBeNull();
    });
  }

  it('opens the editor when a book is clicked', async () => {
    const user = userEvent.setup();
    renderAt('active');

    await user.click(await screen.findByRole('button', { name: /Le Guin/ }));

    expect(
      await screen.findByRole('dialog', {
        name: 'The Left Hand of Darkness',
      }),
    ).toBeVisible();
    expect(screen.getByText(/does not affect score/i)).toBeVisible();
  });

  // A challenge that takes no readings offers no way in to the editor, so the
  // card is not a button at all.
  it('does not open the editor in a complete challenge', async () => {
    const user = userEvent.setup();
    renderAt('complete');

    await screen.findByText(/Le Guin/);
    const card = screen.queryByRole('button', { name: /Le Guin/ });
    if (card) await user.click(card);

    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('MyBooksPage tag plan', () => {
  it('hides Suggest tiles when the shelf is empty', async () => {
    getWorkspaceMock.mockResolvedValue(makeWorkspace({ readings: [] }));

    renderAt('active');

    await screen.findByText('Bingo Score');
    expect(suggestButton()).toBeNull();
  });

  it('hides Suggest tiles in a challenge that takes no readings', async () => {
    renderAt('complete');

    await screen.findByText('Bingo Score');
    expect(suggestButton()).toBeNull();
  });

  it('previews the plan the optimizer returns', async () => {
    const user = userEvent.setup();
    getWorkspaceMock.mockResolvedValue(
      makeWorkspace({
        readings: [
          makeReading({
            eligibleTagIds: [TILE.series.id, TILE.long.id],
            scoringTagIds: [TILE.series.id],
            tagBudget: 2,
          }),
        ],
      }),
    );
    recommendMock.mockResolvedValue({
      entries: [{ readingId: 'reading-1', scoringTagIds: [TILE.long.id] }],
      freebieReadingId: null,
      score: { ...makeWorkspace().score, score: 4 },
      currentScore: { ...makeWorkspace().score, score: 1 },
    });

    renderAt('active');
    await user.click(await screen.findByRole('button', { name: /suggest/i }));

    expect(
      await screen.findByRole('dialog', { name: /suggested tile plan/i }),
    ).toBeVisible();
    expect(screen.getByText('+3.00 pts')).toBeVisible();
    expect(screen.getByText(TILE.series.name)).toBeVisible();
    expect(screen.getByText(`+ ${TILE.long.name}`)).toBeVisible();
  });

  it('says so when the plan changes nothing', async () => {
    const user = userEvent.setup();
    recommendMock.mockResolvedValue({
      entries: [{ readingId: 'reading-1', scoringTagIds: [TILE.series.id] }],
      freebieReadingId: null,
      score: makeWorkspace().score,
      currentScore: makeWorkspace().score,
    });

    renderAt('active');
    await user.click(await screen.findByRole('button', { name: /suggest/i }));

    expect(await screen.findByText(/already the best/i)).toBeVisible();
    expect(
      screen.queryByRole('button', { name: /apply whole plan/i }),
    ).toBeNull();
  });
});

describe('MyBooksPage log link', () => {
  it('opens the add dialog when the top bar links here to log a book', async () => {
    renderAt('active', '/c/ch-1?log=1');

    expect(
      await screen.findByRole('dialog', { name: 'Add New Book' }),
    ).toBeVisible();
  });

  it('ignores the log link in a challenge that takes no readings', async () => {
    renderAt('complete', '/c/ch-1?log=1');

    await screen.findByText(/Le Guin/);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
