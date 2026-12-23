import { QueryClient } from '@tanstack/react-query';

/**
 * Query keys in one place so invalidations cannot drift from the queries they
 * refresh. Ids are sorted and deduped here because keys compare structurally.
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
 * Nothing streams, so freshness comes from refetching on mount, focus and
 * invalidation. `staleTime` 30s: at 0 every navigation refetches through a
 * callable that may cold-start. One retry covers a cold start failing once.
 */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: 30_000,
    },
  },
});
