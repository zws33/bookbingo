import z from 'zod/v4';
import { createCallable } from '../lib/callable';
import type { Tag } from '../types/challenges';
import {
  ListTagsResponseSchema,
  SetTagsResponseSchema,
} from '../types/schemas';

const VoidResponseSchema = z.unknown().transform(() => undefined);

export const listTags = createCallable<
  { challengeId: string },
  { tags: Tag[] }
>('listTags', ListTagsResponseSchema);

export const setTags = createCallable<
  { challengeId: string; labels: string[] },
  { tags: Tag[] }
>('setTags', SetTagsResponseSchema);

export const createTag = createCallable<
  { challengeId: string; label: string },
  { tagId: string }
>('createTag', z.object({ tagId: z.string().min(1) }));

export const updateTag = createCallable<
  { challengeId: string; tagId: string; label: string },
  undefined
>('updateTag', VoidResponseSchema);

export const deleteTag = createCallable<
  { challengeId: string; tagId: string },
  undefined
>('deleteTag', VoidResponseSchema);
