import type { ScoringInput } from '@bookbingo/lib-types';
import type { ScoreDTO } from '../scoring/present.js';

export interface TagPlanEntryDTO {
  readingId: string;
  scoringTagIds: string[];
}

export interface TagPlanDTO {
  entries: TagPlanEntryDTO[];
  /** The reading the plan exempts from the cap, if it uses the exemption. */
  freebieReadingId: string | null;
  /** What the plan would score. */
  score: ScoreDTO;
  /** What the current selection scores, read in the same call for comparison. */
  currentScore: ScoreDTO;
}

/**
 * The planner signals its freebie by assigning one reading more tags than the
 * cap allows, which is the only way a plan can exceed it. A plan that does not
 * use the exemption names no reading, and applying it clears the freebie.
 */
export function readPlan(
  assignments: ReadonlyMap<string, string[]>,
  tagCap: number,
): { entries: TagPlanEntryDTO[]; freebieReadingId: string | null } {
  const entries = [...assignments].map(([readingId, scoringTagIds]) => ({
    readingId,
    scoringTagIds,
  }));
  return {
    entries,
    freebieReadingId:
      entries.find((entry) => entry.scoringTagIds.length > tagCap)?.readingId ??
      null,
  };
}

/** A reading the plan selects nothing for is a candidate, not a scoring book. */
export function toPlanScoringInputs(
  entries: readonly TagPlanEntryDTO[],
  freebieReadingId: string | null,
): ScoringInput[] {
  return entries
    .filter((entry) => entry.scoringTagIds.length > 0)
    .map((entry) => ({
      tags: entry.scoringTagIds,
      isFreebie: entry.readingId === freebieReadingId,
    }));
}
