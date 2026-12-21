import { QueryClient } from '@tanstack/react-query';

/**
 * Query keys, in one place so a mutation's invalidation cannot drift from the
 * query it is meant to refresh. Keys are compared structurally, so the ids a
 * caller passes are sorted and deduped here rather than at each call site.
 */
export const queryKeys = {
  users: ['users'] as const,
  userProfile: (userId: string) => ['userProfile', userId] as const,
  myChallenges: ['myChallenges'] as const,
  challenge: (challengeId: string) => ['challenge', challengeId] as const,
  boardConfig: (challengeId: string) => ['boardConfig', challengeId] as const,
  tags: (challengeId: string) => ['tags', challengeId] as const,
  leaderboard: (challengeId: string) => ['leaderboard', challengeId] as const,
  readings: (challengeId: string, userId: string) =>
    ['readings', challengeId, userId] as const,
  library: (challengeId: string) => ['library', challengeId] as const,
  workspace: (challengeId: string) => ['workspace', challengeId] as const,
  score: (challengeId: string, userId: string) =>
    ['score', challengeId, userId] as const,
  bookSearch: (query: string) => ['bookSearch', query] as const,
  isbnLookup: (isbn13: string) => ['isbnLookup', isbn13] as const,
};

/**
 * Nothing streams, so freshness comes from refetching on mount, on focus, and
 * on invalidation.
 *
 * `staleTime` 30s: at 0 every navigation refetches through a callable that may
 * cold-start, for data that changes a few times a week.
 *
 * Every challenge-scoped key names its challenge. Without that, switching
 * challenges serves the previous one's readings, board and scores from cache.
 *
 * One retry covers a cold start failing once; more only delays the error.
 */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: 30_000,
    },
  },
});
