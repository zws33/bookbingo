import type { Tile, UserProfile } from '@bookbingo/lib-types';
import type { Book, Reading, Score, Workspace } from '../types/schemas';

/**
 * A four-tile stand-in for the served catalog. Ids and names match the real
 * ones so assertions read the way the UI does, but the list stays small enough
 * that a test can assert on the whole of it.
 */
export const TILE = {
  reread: { id: 't01', name: 'unfinished reread' },
  series: { id: 't02', name: 'part of a series' },
  long: { id: 't03', name: '1000+ pages' },
  short: { id: 't04', name: 'under 100 pages' },
} as const;

export const TILE_CATALOG: Tile[] = Object.values(TILE);

export const MAX_TILES_PER_BOOK = 3;

/**
 * Stands in for `useTileCatalog` in component tests, which would otherwise
 * call a Cloud Function. Use it through a `vi.mock` factory:
 *
 *   vi.mock('../hooks/useTileCatalog', async () => ({
 *     useTileCatalog: (await import('../testing/fixtures')).tileCatalogStub,
 *   }));
 */
export function tileCatalogStub() {
  return {
    tiles: TILE_CATALOG,
    maxTilesPerBook: MAX_TILES_PER_BOOK,
    getTileById: (id: string) => TILE_CATALOG.find((tile) => tile.id === id),
    loading: false,
    error: undefined,
  };
}

export function makeBook(overrides: Partial<Book> = {}): Book {
  return {
    id: 'book-1',
    title: 'The Left Hand of Darkness',
    author: 'Ursula K. Le Guin',
    thumbnailUrl: null,
    ...overrides,
  };
}

/** A reading as the API returns it: its book already joined. */
export function makeScore(overrides: Partial<Score> = {}): Score {
  return {
    score: 1,
    varietyPoints: 1,
    volumePoints: 0,
    tileCounts: {},
    totalBooks: 1,
    ...overrides,
  };
}

export function makeWorkspace(overrides: Partial<Workspace> = {}): Workspace {
  return {
    challengeId: 'ch-1',
    tagCap: MAX_TILES_PER_BOOK,
    tags: TILE_CATALOG,
    freebieReadingId: null,
    readings: [makeReading()],
    score: makeScore(),
    ...overrides,
  };
}

export function makeReading(overrides: Partial<Reading> = {}): Reading {
  return {
    id: 'reading-1',
    userId: 'user-1',
    bookId: 'book-1',
    book: makeBook(),
    eligibleTagIds: [TILE.series.id],
    scoringTagIds: [TILE.series.id],
    commitment: 'committed' as const,
    tagBudget: 1,
    isFreebie: false,
    readAt: new Date('2026-01-01'),
    createdAt: new Date('2026-01-01'),
    ...overrides,
  };
}

export function makeUserProfile(
  overrides: Partial<UserProfile> = {},
): UserProfile {
  return {
    id: 'user-1',
    name: 'Test User',
    photoURL: null,
    ...overrides,
  };
}
