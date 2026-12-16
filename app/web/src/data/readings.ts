import { createCallable } from '../lib/callable';
import {
  ListReadingsResponseSchema,
  ReadingSchema,
  type PublicReading,
  type Reading,
} from '../types/schemas';
import { z } from 'zod/v4';

const VoidResponseSchema = z.unknown().transform(() => undefined);

/**
 * One member's claimed books in a challenge, newest first, each with its book
 * already resolved. Readings the member is still weighing are theirs alone and
 * are not returned; `getWorkspace` serves those to the member who owns them.
 */
export const listReadings = createCallable<
  { challengeId: string; userId: string },
  { readings: PublicReading[] }
>('listReadings', ListReadingsResponseSchema);

/**
 * Marks a book read, or returns it to the planned state. A book that still
 * counts refuses to go back: clear its counting tiles first.
 */
export const setReadingCompletion = createCallable<
  { challengeId: string; readingId: string; completed: boolean },
  Reading
>('setReadingCompletion', ReadingSchema);

/**
 * Writes take no userId: the server uses the caller's token, so a reading is
 * written as the caller's unless their role lets them edit another member's.
 */
export const createReading = createCallable<
  {
    challengeId: string;
    bookId: string;
    eligibleTagIds: string[];
    isFreebie: boolean;
  },
  { readingId: string }
>('createReading', z.object({ readingId: z.string().min(1) }));

export const deleteReading = createCallable<
  { challengeId: string; readingId: string },
  undefined
>('deleteReading', VoidResponseSchema);

type TagEdit = { challengeId: string; readingId: string; tagId: string };
type TagsEdit = { challengeId: string; readingId: string; tagIds: string[] };

/**
 * Every tag edit answers with the reading it changed, so a caller replaces one
 * item in its cache rather than refetching the list.
 */
export const addEligibleTag = createCallable<TagEdit, Reading>(
  'addEligibleTag',
  ReadingSchema,
);

export const removeEligibleTag = createCallable<TagEdit, Reading>(
  'removeEligibleTag',
  ReadingSchema,
);

export const replaceEligibleTags = createCallable<TagsEdit, Reading>(
  'replaceEligibleTags',
  ReadingSchema,
);

export const addScoringTag = createCallable<TagEdit, Reading>(
  'addScoringTag',
  ReadingSchema,
);

export const removeScoringTag = createCallable<TagEdit, Reading>(
  'removeScoringTag',
  ReadingSchema,
);

export const replaceScoringTags = createCallable<TagsEdit, Reading>(
  'replaceScoringTags',
  ReadingSchema,
);

/** `readingId: null` clears the freebie without moving it. */
export const moveFreebie = createCallable<
  { challengeId: string; readingId: string | null },
  Reading | null
>('moveFreebie', ReadingSchema.nullable());
