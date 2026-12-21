import { HttpsError, type CallableRequest } from 'firebase-functions/v2/https';
import { parseRequest, requireAuth } from '../callable.js';
import { logEvent, logFailure } from '../observability.js';
import { deriveBookId, normalizeForKey } from './bookIdentity.js';
import type { Book, BookRepository } from './store.js';
import { toHttpsError } from './providerErrors.js';
import {
  CreateManualBookRequestSchema,
  GetBookDetailsRequestSchema,
  IsbnLookupRequestSchema,
} from './schema.js';
import { ProviderError, type BookProvider } from './types.js';

export const OPEN_LIBRARY = 'openLibrary';
export const ISBN = 'isbn';

/**
 * Books are global, not challenge-scoped (rule 2), so neither method takes a
 * `challengeId` or checks a membership. Being signed in is the whole bar.
 */
export function bookHandlers(
  booksRepo: BookRepository,
  provider: BookProvider,
) {
  return {
    /**
     * Ensures the catalog book exists and returns it whole.
     *
     * The client renders the book straight from this response, so returning
     * only an id would mean a second round trip to read back what was just
     * written.
     */
    async fetchDetails(request: CallableRequest<unknown>): Promise<Book> {
      const { uid } = requireAuth(request, 'fetch book details');
      const { externalId } = parseRequest(
        GetBookDetailsRequestSchema,
        request.data,
      );
      const startedAt = Date.now();

      let details;
      try {
        details = await provider.getDetails(externalId);
      } catch (error) {
        logFailure('book.fetch', error, {
          uid,
          externalId,
          outcome: 'error',
          stage: 'provider',
          durationMs: Date.now() - startedAt,
          ...(error instanceof ProviderError
            ? { upstreamStatus: error.status, upstreamUrl: error.url }
            : {}),
        });
        throw toHttpsError(error, 'Could not load book details.');
      }

      const book: Book = {
        id: deriveBookId({
          openLibraryKey: details.externalId,
          title: details.title,
          author: details.author,
        }),
        title: details.title.trim(),
        author: details.author.trim(),
        thumbnailUrl: details.thumbnailUrl,
      };

      let written: { bookId: string; created: boolean };
      try {
        written = await booksRepo.createIfAbsent(
          // Not the caller: a provider book is nobody's entry.
          { ...book, createdBy: null },
          [
            {
              source: OPEN_LIBRARY,
              externalId: details.externalId,
              details: {},
            },
          ],
        );
      } catch (error) {
        logFailure('book.fetch', error, {
          uid,
          externalId,
          outcome: 'error',
          durationMs: Date.now() - startedAt,
        });
        throw new HttpsError('internal', 'Failed to create book.');
      }

      logEvent('book.fetch', {
        uid,
        externalId,
        outcome: 'ok',
        bookId: written.bookId,
        bookCreated: written.created,
        hasAuthor: details.author !== '',
        durationMs: Date.now() - startedAt,
      });
      return book;
    },

    async lookupByIsbn(request: CallableRequest<unknown>): Promise<Book> {
      const { uid } = requireAuth(request, 'look up a book by ISBN');
      const { isbn } = parseRequest(IsbnLookupRequestSchema, request.data);
      const startedAt = Date.now();

      const existing = await booksRepo.findByExternalRef(ISBN, isbn);
      if (existing) {
        logEvent('book.isbn_lookup', {
          uid,
          isbn,
          source: 'local',
          outcome: 'ok',
          bookId: existing.id,
          bookCreated: false,
          durationMs: Date.now() - startedAt,
        });
        return existing;
      }

      let result;
      try {
        result = await provider.lookupIsbn(isbn);
      } catch (error) {
        logFailure('book.isbn_lookup', error, {
          uid,
          isbn,
          outcome: 'error',
          stage: 'provider',
          durationMs: Date.now() - startedAt,
          ...(error instanceof ProviderError
            ? { upstreamStatus: error.status, upstreamUrl: error.url }
            : {}),
        });
        throw toHttpsError(error, 'Could not look up that ISBN.');
      }

      if (result === null) {
        logEvent('book.isbn_lookup', {
          uid,
          isbn,
          source: OPEN_LIBRARY,
          outcome: 'not-found',
          durationMs: Date.now() - startedAt,
        });
        throw new HttpsError('not-found', 'No book found for that ISBN.');
      }

      const book: Book = {
        id: deriveBookId({
          openLibraryKey: result.workKey,
          title: result.title,
          author: result.author,
        }),
        title: result.title.trim(),
        author: result.author.trim(),
        thumbnailUrl: result.thumbnailUrl,
      };

      let written: { bookId: string; created: boolean };
      try {
        written = await booksRepo.createIfAbsent({ ...book, createdBy: null }, [
          { source: OPEN_LIBRARY, externalId: result.workKey, details: {} },
          {
            source: ISBN,
            externalId: isbn,
            details: {
              editionKey: result.editionKey,
              publisher: result.publisher,
              publishDate: result.publishDate,
              language: result.language,
            },
          },
        ]);
      } catch (error) {
        logFailure('book.isbn_lookup', error, {
          uid,
          isbn,
          outcome: 'error',
          durationMs: Date.now() - startedAt,
        });
        throw new HttpsError('internal', 'Failed to create book.');
      }

      logEvent('book.isbn_lookup', {
        uid,
        isbn,
        source: OPEN_LIBRARY,
        outcome: 'ok',
        bookId: written.bookId,
        bookCreated: written.created,
        hasAuthor: result.author !== '',
        durationMs: Date.now() - startedAt,
      });
      return book;
    },

    async createManual(request: CallableRequest<unknown>): Promise<Book> {
      const { uid } = requireAuth(request, 'add a book');
      const { title, author, thumbnailUrl } = parseRequest(
        CreateManualBookRequestSchema,
        request.data,
      );

      // Punctuation-only input normalizes to an empty key shared by every
      // such book.
      if (normalizeForKey(title) === '' || normalizeForKey(author) === '') {
        throw new HttpsError(
          'invalid-argument',
          'Title and author must contain at least one letter or digit.',
        );
      }

      const startedAt = Date.now();
      const book: Book = {
        id: deriveBookId({ title, author }),
        title,
        author,
        thumbnailUrl,
      };

      try {
        const written = await booksRepo.createIfAbsent({
          ...book,
          createdBy: uid,
        });
        logEvent('book.manual', {
          uid,
          outcome: 'ok',
          bookId: written.bookId,
          bookCreated: written.created,
          hasThumbnailUrl: thumbnailUrl !== null,
          durationMs: Date.now() - startedAt,
        });
        return book;
      } catch (error) {
        logFailure('book.manual', error, {
          uid,
          outcome: 'error',
          durationMs: Date.now() - startedAt,
        });
        throw new HttpsError('internal', 'Failed to create book.');
      }
    },
  };
}
