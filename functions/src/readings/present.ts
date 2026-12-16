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

/**
 * What another member may see: the claim and the book, never the eligible set
 * behind it. `commitment` and `tagBudget` are left out for the same reason —
 * both are derived from the eligible set and would report its size.
 */
export interface PublicReadingDTO {
  id: string;
  userId: string;
  bookId: string;
  scoringTagIds: string[];
  isFreebie: boolean;
  readAt?: string;
  createdAt: string;
  updatedAt?: string;
  book: Book;
}

/**
 * A book the member has read. `read_at` carries the state: null is planned,
 * a timestamp is read. Scoring answers to this, so it is not merely a date.
 */
export function isCompleted(reading: Reading): boolean {
  return reading.readAt !== undefined;
}

/**
 * A reading with no scoring tags is a book the member is still weighing, which
 * is theirs to see and nobody else's. Callers filter on this before presenting
 * someone else's shelf.
 */
export function isClaimed(reading: Reading): boolean {
  return reading.scoringTagIds.length > 0;
}

export function toPublicReadingDTO(
  reading: Reading & { book: Book },
): PublicReadingDTO {
  return {
    id: reading.id,
    userId: reading.userId,
    bookId: reading.bookId,
    scoringTagIds: reading.scoringTagIds,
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
