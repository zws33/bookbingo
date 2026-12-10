import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { searchBooks } from '../lib/bookSearch';
import { queryKeys } from '../lib/queryClient';
import type { BookSearchResult } from '../types/schemas';

// Open Library rate-limits aggressively, so search favors fewer calls over
// responsiveness: a long pause before firing, no queries under 4 characters
// (3 would fire on a bare "The"), no retries, and results reused for 30
// minutes after last use.
export const MIN_QUERY_LENGTH = 4;
export const SEARCH_DEBOUNCE_MS = 1000;
const SEARCH_CACHE_MS = 30 * 60 * 1000;

const NO_RESULTS: BookSearchResult[] = [];

// Matches the server's cache key, so case and spacing changes reuse an entry
// instead of calling again.
export function normalizeSearchQuery(query: string): string {
  return query.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
}

function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}

/**
 * Each query text is its own cache entry and only the current one is read, so
 * a slow response to an earlier query can never replace the latest results.
 */
export function useBookSearch(query: string) {
  const normalized = normalizeSearchQuery(query);
  const debouncedQuery = useDebouncedValue(normalized, SEARCH_DEBOUNCE_MS);
  const isActive = normalized.length >= MIN_QUERY_LENGTH;
  const enabled = debouncedQuery.length >= MIN_QUERY_LENGTH;

  const { data, isPending, error } = useQuery({
    queryKey: queryKeys.bookSearch(debouncedQuery),
    queryFn: () => searchBooks(debouncedQuery),
    enabled,
    // A retry after a 429 only deepens the rate limit.
    retry: false,
    staleTime: Infinity,
    gcTime: SEARCH_CACHE_MS,
  });

  const isSettled = normalized === debouncedQuery;

  return {
    results: isActive && isSettled ? (data ?? NO_RESULTS) : NO_RESULTS,
    searching: isActive && (!isSettled || (enabled && isPending)),
    error: isActive && isSettled ? (error ?? undefined) : undefined,
  };
}
