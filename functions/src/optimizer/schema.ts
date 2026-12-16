import z from 'zod/v4';
import { ChallengeRef } from '../challenges/schema.js';
import {
  MAX_READINGS_PER_USER,
  MAX_TAGS_PER_CHALLENGE,
} from '../common/limits.js';

/** The caller's own collection, so the challenge is the whole reference. */
export const RecommendTagPlanRequestSchema = ChallengeRef;

const PlanEntry = z.object({
  readingId: z.string().trim().min(1),
  scoringTagIds: z.array(z.string().trim().min(1)).max(MAX_TAGS_PER_CHALLENGE),
});

/**
 * The plan the member keeps, which is theirs to edit first — a recommendation
 * is not replayed by id. A reading left out keeps its current selection.
 */
export const ApplyTagPlanRequestSchema = ChallengeRef.extend({
  entries: z.array(PlanEntry).max(MAX_READINGS_PER_USER),
  freebieReadingId: z.string().trim().min(1).nullable(),
});
