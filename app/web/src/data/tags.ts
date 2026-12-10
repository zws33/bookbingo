import z from 'zod/v4';
import { createCallable } from '../lib/callable';
import type { Tag } from '../types/challenges';
import {
  ListTagsResponseSchema,
  SetTagsResponseSchema,
} from '../types/schemas';

const VoidResponseSchema = z.unknown().transform(() => undefined);

/** The challenge's vocabulary, ordered by label. Every active member may read it. */
export const listTags = createCallable<
  { challengeId: string },
  { tags: Tag[] }
>('listTags', ListTagsResponseSchema);

/**
 * Replaces the whole vocabulary and answers with what the challenge now holds.
 * Draft-only: every surviving label is issued a new id, so a challenge with
 * readings against its tags refuses this.
 */
export const setTags = createCallable<
  { challengeId: string; labels: string[] },
  { tags: Tag[] }
>('setTags', SetTagsResponseSchema);

/** One label at a time, for an addition that should not churn the other ids. */
export const createTag = createCallable<
  { challengeId: string; label: string },
  { tagId: string }
>('createTag', z.object({ tagId: z.string().min(1) }));

/** A rename keeps the id, so it does not disturb any score. */
export const updateTag = createCallable<
  { challengeId: string; tagId: string; label: string },
  undefined
>('updateTag', VoidResponseSchema);

/** Refused while any reading or reading-list entry still references the tag. */
export const deleteTag = createCallable<
  { challengeId: string; tagId: string },
  undefined
>('deleteTag', VoidResponseSchema);
