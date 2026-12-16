import z from 'zod/v4';
import { ChallengeRef } from '../challenges/schema.js';

const ReadingTags = z.array(z.string().trim().min(1));

const ReadingRef = ChallengeRef.extend({
  readingId: z.string().trim().min(1),
});

export const ListChallengeReadingsRequestSchema = ChallengeRef.extend({
  userId: z.string().trim().min(1),
});

export const GetLeaderboardRequestSchema = ChallengeRef;

export const CreateChallengeReadingRequestSchema = ChallengeRef.extend({
  bookId: z.string().trim().min(1),
  eligibleTagIds: ReadingTags,
  isFreebie: z.boolean(),
});

export const DeleteChallengeReadingRequestSchema = ReadingRef;

export const ReadingTagRequestSchema = ReadingRef.extend({
  tagId: z.string().trim().min(1),
});

export const ReplaceReadingTagsRequestSchema = ReadingRef.extend({
  tagIds: ReadingTags,
});

/** Null clears the freebie without moving it to another reading. */
export const MoveFreebieRequestSchema = ChallengeRef.extend({
  readingId: z.string().trim().min(1).nullable(),
});

/** False returns the reading to the planned state. */
export const SetCompletionRequestSchema = ReadingRef.extend({
  completed: z.boolean(),
});
