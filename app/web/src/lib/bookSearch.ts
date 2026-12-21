import { httpsCallable } from 'firebase/functions';
import { log } from '@bookbingo/lib-util';
import { errorCode } from './errorCode.js';
import { functions } from './firebase';
import {
  BookResponseSchema,
  SearchBooksResponseSchema,
  type Book,
  type BookSearchResult,
} from 'src/types/schemas';

// `searchBooks` has no v2: it reads the provider and touches no store.
const api = {
  fetchBookDetails: httpsCallable(functions, 'fetchBookDetails'),
  searchBooks: httpsCallable(functions, 'searchBooks'),
  lookupBookByIsbn: httpsCallable(functions, 'lookupBookByIsbn'),
};

export async function searchBooks(query: string): Promise<BookSearchResult[]> {
  const startedAt = Date.now();
  try {
    const result = await api.searchBooks({ q: query });
    const parsed = SearchBooksResponseSchema.parse(result.data);
    log.event('book_search', {
      result_count: parsed.length,
      duration_ms: Date.now() - startedAt,
    });
    return parsed;
  } catch (error) {
    log.error('bookSearch', error);
    log.event('book_search_error', {
      code: errorCode(error),
      duration_ms: Date.now() - startedAt,
    });
    throw error;
  }
}

/** Ensures the catalog book exists and returns it whole. */
export async function resolveBook(externalId: string): Promise<Book> {
  const startedAt = Date.now();
  try {
    const result = await api.fetchBookDetails({
      externalId,
    });
    const parsed = BookResponseSchema.parse(result.data);
    log.event('book_fetch', {
      external_id: externalId,
      duration_ms: Date.now() - startedAt,
    });
    return parsed;
  } catch (error) {
    log.error('bookFetch', error);
    log.event('book_fetch_error', {
      external_id: externalId,
      code: errorCode(error),
      duration_ms: Date.now() - startedAt,
    });
    throw error;
  }
}

export async function lookupBookByIsbn(isbn13: string): Promise<Book> {
  const startedAt = Date.now();
  try {
    const result = await api.lookupBookByIsbn({ isbn: isbn13 });
    const parsed = BookResponseSchema.parse(result.data);
    log.event('book_isbn_lookup', { duration_ms: Date.now() - startedAt });
    return parsed;
  } catch (error) {
    log.error('bookIsbnLookup', error);
    log.event('book_isbn_lookup_error', {
      code: errorCode(error),
      duration_ms: Date.now() - startedAt,
    });
    throw error;
  }
}
