import { useQuery } from '@tanstack/react-query';
import { parseIsbn } from '@bookbingo/lib-util';
import { lookupBookByIsbn } from '../lib/bookSearch';
import { queryKeys } from '../lib/queryClient';

export function useIsbnLookup(input: string) {
  const isbn13 = parseIsbn(input);

  const { data, isFetching, error } = useQuery({
    queryKey: queryKeys.isbnLookup(isbn13 ?? ''),
    queryFn: () => lookupBookByIsbn(isbn13!),
    enabled: isbn13 !== null,
    // A retry after a 429 only deepens the rate limit.
    retry: false,
    staleTime: Infinity,
  });

  return {
    isValid: isbn13 !== null,
    book: isbn13 ? data : undefined,
    isLoading: isbn13 !== null && isFetching,
    error: isbn13 ? (error ?? undefined) : undefined,
  };
}
