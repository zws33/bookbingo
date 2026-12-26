import { createCallable } from '../lib/callable';
import { ScoreSchema, type Score } from '../types/schemas';

export const getScore = createCallable<
  { challengeId: string; userId: string },
  Score
>('getScore', ScoreSchema);
