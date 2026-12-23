import { createContext, use } from 'react';
import type { ChallengeSummary } from '../types/challenges';

export interface ChallengeContextValue {
  challenges: ChallengeSummary[];
  /** The challenge the URL names, once confirmed to be one of ours. */
  active: ChallengeSummary | undefined;
  loading: boolean;
  error: Error | undefined;
}

/**
 * Kept apart from `ChallengeProvider`, the only file that imports
 * `data/challenges` and so the Firebase client: a consumer must not pull in
 * Firebase config.
 */
export const ChallengeContext = createContext<
  ChallengeContextValue | undefined
>(undefined);

export function useChallenges(): ChallengeContextValue {
  const value = use(ChallengeContext);
  if (!value) {
    throw new Error('useChallenges must be used within a ChallengeProvider');
  }
  return value;
}

/**
 * The active challenge, for anything rendered under `/c/:challengeId`.
 * `ChallengeLayout` has already resolved it, so this never returns undefined.
 */
export function useActiveChallenge(): ChallengeSummary {
  const { active } = useChallenges();
  if (!active) {
    throw new Error(
      'useActiveChallenge must be used under a resolved /c/:challengeId route',
    );
  }
  return active;
}
