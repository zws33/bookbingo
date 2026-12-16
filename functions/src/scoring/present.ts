import type { ScoreBreakdown, ScoringInput } from '@bookbingo/lib-types';
import { isCompleted } from '../readings/present.js';
import type { Reading } from '../readings/store.js';

/**
 * The score breakdown as the API returns it.
 *
 * `tileCounts` is a Record, not the domain's Map: JSON has no Map, and an
 * encoded one arrives as `{}`. It is also where the domain's `tagCounts`
 * becomes the wire's `tile` (challenge-model rule 13).
 */
export interface ScoreDTO {
  score: number;
  varietyPoints: number;
  volumePoints: number;
  tileCounts: Record<string, number>;
  totalBooks: number;
}

export function toScoreDTO(breakdown: ScoreBreakdown): ScoreDTO {
  return {
    score: breakdown.score,
    varietyPoints: breakdown.varietyPoints,
    volumePoints: breakdown.volumePoints,
    tileCounts: Object.fromEntries(breakdown.tagCounts),
    totalBooks: breakdown.totalBooks,
  };
}

/** A reading with nothing selected is a candidate, not a book the score counts. */
/**
 * A planned book scores nothing: the claim is only real once the member has
 * read it. `replaceScoringTags` refuses the selection in the first place, so
 * this covers rows written before that rule.
 */
export function toScoringInputs(readings: Reading[]): ScoringInput[] {
  return readings
    .filter(
      (reading) => isCompleted(reading) && reading.scoringTagIds.length > 0,
    )
    .map((reading) => ({
      tags: reading.scoringTagIds,
      isFreebie: reading.isFreebie,
    }));
}
