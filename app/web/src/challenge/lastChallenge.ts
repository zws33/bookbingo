const KEY = 'bookbingo.lastChallengeId';

/**
 * A hint, validated against the fetched membership list on every use. Storage
 * throws in Safari's private mode.
 */
export function readLastChallengeId(): string | undefined {
  try {
    return window.localStorage.getItem(KEY) ?? undefined;
  } catch {
    return undefined;
  }
}

export function writeLastChallengeId(challengeId: string): void {
  try {
    window.localStorage.setItem(KEY, challengeId);
  } catch {
    // Ignored: the resolver falls back to the chooser.
  }
}
