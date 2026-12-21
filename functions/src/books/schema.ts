import { z } from 'zod/v4';
import { OPEN_LIBRARY_WORK_KEY } from './bookIdentity.js';
import { parseIsbn } from './isbn.js';

const normalizeSearchQuery = (value: string) =>
  value.normalize('NFKC').replace(/\s+/g, ' ').trim();

export const BookSearchQuerySchema = z.object({
  q: z
    .string({
      error: 'Search query must be a string.',
    })
    .transform(normalizeSearchQuery)
    .pipe(
      z
        .string()
        .min(1, 'Enter a title, author, or ISBN.')
        .max(200, 'Search queries must be 200 characters or fewer.'),
    ),
});

export type BookSearchQuery = z.infer<typeof BookSearchQuerySchema>;

export const GetBookDetailsRequestSchema = z.object({
  externalId: z
    .string()
    .trim()
    .regex(OPEN_LIBRARY_WORK_KEY, 'Not an Open Library work key.'),
});

export type GetBookDetailsRequest = z.infer<typeof GetBookDetailsRequestSchema>;

export const IsbnLookupRequestSchema = z.object({
  isbn: z
    .string({ error: 'That is not a valid ISBN.' })
    .trim()
    .transform(parseIsbn)
    .pipe(z.string({ error: 'That is not a valid ISBN.' })),
});

export type IsbnLookupRequest = z.infer<typeof IsbnLookupRequestSchema>;

/** The cover is the only metadata `books` stores. */
export const CreateManualBookRequestSchema = z.object({
  title: z.string().trim().min(1),
  author: z.string().trim().min(1),
  thumbnailUrl: z.url().nullable(),
});
