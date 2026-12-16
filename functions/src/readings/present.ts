import type { Book } from '../books/store.js';
import type { Reading } from './store.js';

export type Commitment = 'candidate' | 'partial' | 'committed';

/**
 * Instants are ISO strings, not Dates: the callable protocol encodes responses
 * as JSON, where a Date would arrive as `{}`.
 */
export interface ReadingDTO {
  id: string;
  userId: string;
  bookId: string;
  eligibleTagIds: string[];
  scoringTagIds: string[];
  commitment: Commitment;
  tagBudget: number;
  isFreebie: boolean;
  readAt?: string;
  createdAt: string;
  updatedAt?: string;
  book: Book;
}

function commitmentOf(reading: Reading): Commitment {
  if (reading.scoringTagIds.length === 0) return 'candidate';
  if (reading.scoringTagIds.length < reading.eligibleTagIds.length) {
    return 'partial';
  }
  return 'committed';
}

/** How many of a reading's eligible tags it may score. */
export function tagBudget(reading: Reading, tagCap: number): number {
  return reading.isFreebie
    ? reading.eligibleTagIds.length
    : Math.min(tagCap, reading.eligibleTagIds.length);
}

export function toReadingDTO(
  reading: Reading & { book: Book },
  tagCap: number,
): ReadingDTO {
  return {
    id: reading.id,
    userId: reading.userId,
    bookId: reading.bookId,
    eligibleTagIds: reading.eligibleTagIds,
    scoringTagIds: reading.scoringTagIds,
    commitment: commitmentOf(reading),
    tagBudget: tagBudget(reading, tagCap),
    isFreebie: reading.isFreebie,
    createdAt: reading.createdAt.toISOString(),
    ...(reading.readAt !== undefined && {
      readAt: reading.readAt.toISOString(),
    }),
    ...(reading.updatedAt !== undefined && {
      updatedAt: reading.updatedAt.toISOString(),
    }),
    book: reading.book,
  };
}
