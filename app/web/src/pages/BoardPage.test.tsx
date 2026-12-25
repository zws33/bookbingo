import { describe, expect, it, vi, beforeEach } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderInChallenge } from '../testing/challenge-utils';
import { makeSummary } from '../testing/challengeFixtures';
import {
  makeBook,
  makeReading,
  MAX_TILES_PER_BOOK,
  TILE,
  TILE_CATALOG,
} from '../testing/fixtures';
import { BoardPage } from './BoardPage';

vi.mock('../data/readings', () => ({ listReadings: vi.fn() }));
vi.mock('../data/boardConfig', () => ({ getBoardConfig: vi.fn() }));

import { getBoardConfig } from '../data/boardConfig';
import { listReadings } from '../data/readings';

const listReadingsMock = vi.mocked(listReadings);
const getBoardConfigMock = vi.mocked(getBoardConfig);

beforeEach(() => {
  listReadingsMock.mockReset();
  listReadingsMock.mockResolvedValue({
    readings: [
      makeReading({
        id: 'reading-1',
        book: makeBook({ title: 'Dune' }),
        scoringTagIds: [TILE.series.id, TILE.long.id],
      }),
      makeReading({
        id: 'reading-2',
        book: makeBook({ title: 'Emma' }),
        scoringTagIds: [TILE.series.id, 'removed-tag'],
      }),
    ],
  });
  getBoardConfigMock.mockReset();
  getBoardConfigMock.mockResolvedValue({
    tiles: TILE_CATALOG,
    maxTilesPerBook: MAX_TILES_PER_BOOK,
  });
});

function renderBoardPage() {
  const summary = makeSummary({ id: 'ch-1' });
  const user = userEvent.setup();
  const view = renderInChallenge(<BoardPage userId="user-1" />, {
    route: '/c/ch-1/board',
    path: '/c/:challengeId/board',
    challenges: [summary],
    active: summary,
  });
  return { user, ...view };
}

const tileButton = (name: RegExp) => screen.findByRole('button', { name });

describe('BoardPage', () => {
  it('counts only tiles in the vocabulary as covered', async () => {
    renderBoardPage();

    expect(await screen.findByText('2 of 4 covered')).toBeVisible();
  });

  it('waits for readings rather than showing every tile unclaimed', async () => {
    listReadingsMock.mockReturnValue(new Promise(() => {}));
    renderBoardPage();

    expect(await screen.findByText('Loading...')).toBeVisible();
    expect(screen.queryByText(/covered/)).toBeNull();
  });

  it('shows an error when readings fail', async () => {
    listReadingsMock.mockRejectedValue(new Error('functions/unavailable'));
    renderBoardPage();

    expect(await screen.findByText(/functions\/unavailable/)).toBeVisible();
  });

  it('lists the books that claim a tile', async () => {
    const { user } = renderBoardPage();

    await user.click(await tileButton(/part of a series/));

    const dialog = await screen.findByRole('dialog', {
      name: TILE.series.name,
    });
    expect(within(dialog).getByText('Dune')).toBeVisible();
    expect(within(dialog).getByText('Emma')).toBeVisible();
  });
});
