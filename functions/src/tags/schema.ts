import z from 'zod/v4';
import { ChallengeRef } from '../challenges/schema.js';
import {
  MAX_TAGS_PER_CHALLENGE,
  MIN_TAGS_PER_CHALLENGE,
} from '../common/limits.js';

/** Matches the `tags_label_check` bound, so a too-long label never reaches the insert. */
const TagLabel = z.string().trim().min(1).max(100);

const TagRef = ChallengeRef.extend({
  tagId: z.string().trim().min(1),
});

export const ListTagsRequestSchema = ChallengeRef;

export const CreateTagRequestSchema = ChallengeRef.extend({
  label: TagLabel,
});

export const UpdateTagRequestSchema = TagRef.extend({
  label: TagLabel,
});

export const DeleteTagRequestSchema = TagRef;

/**
 * The duplicate check is here rather than left to `tags_challenge_label_idx`:
 * the index fires mid-transaction and names the constraint, not the label that
 * repeated, so the owner cannot tell which of 49 lines to fix.
 */
export const SetTagsRequestSchema = ChallengeRef.extend({
  labels: z
    .array(TagLabel)
    .min(
      MIN_TAGS_PER_CHALLENGE,
      `A challenge needs at least ${MIN_TAGS_PER_CHALLENGE} tags.`,
    )
    .max(
      MAX_TAGS_PER_CHALLENGE,
      `A challenge holds at most ${MAX_TAGS_PER_CHALLENGE} tags.`,
    ),
}).superRefine(({ labels }, ctx) => {
  const seen = new Set<string>();
  for (const [index, label] of labels.entries()) {
    const key = label.toLowerCase();
    if (seen.has(key)) {
      ctx.addIssue({
        code: 'custom',
        path: ['labels', index],
        message: `"${label}" is listed twice. Two tags differing only in case are the same tag.`,
      });
      return;
    }
    seen.add(key);
  }
});
