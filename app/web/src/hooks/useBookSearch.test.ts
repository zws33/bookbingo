import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { Providers } from '../testing/test-utils';
import { useBookSearch } from './useBookSearch';
import type { BookSearchResult } from '../types/schemas';

vi.mock('../lib/bookSearch', () => ({
  searchBooks: vi.fn(),
}));

import { searchBooks } from '../lib/bookSearch';

const searchBooksMock = vi.mocked(searchBooks);

beforeEach(() => {
  searchBooksMock.mockReset();
});

const result = (externalId: string, title: string): BookSearchResult => ({
  externalId,
  title,
  author: 'Frank Herbert',
  thumbnailUrl: null,
  publishedDate: null,
});

const render = (query: string) =>
  renderHook(({ q }) => useBookSearch(q), {
    wrapper: Providers,
    initialProps: { q: query },
  });

describe('useBookSearch', () => {
  it('does not search below four characters', () => {
    const { result: hook } = render('The ');

    expect(searchBooksMock).not.toHaveBeenCalled();
    expect(hook.current.searching).toBe(false);
    expect(hook.current.results).toEqual([]);
  });

  it('reports searching while the debounce is pending', () => {
    searchBooksMock.mockResolvedValue([]);

    const { result: hook, rerender } = render('');
    rerender({ q: 'dune' });

    expect(hook.current.searching).toBe(true);
    expect(hook.current.results).toEqual([]);
    expect(searchBooksMock).not.toHaveBeenCalled();
  });

  it('exposes the results for the query', async () => {
    const books = [result('OL1W', 'Dune')];
    searchBooksMock.mockResolvedValue(books);

    const { result: hook } = render('dune');

    await waitFor(() => expect(hook.current.searching).toBe(false));
    expect(hook.current.results).toEqual(books);
    expect(searchBooksMock).toHaveBeenCalledWith('dune');
  });

  it('reuses the cached results for a query differing only in case and spacing', async () => {
    searchBooksMock.mockResolvedValue([result('OL1W', 'Dune')]);

    const { result: hook, rerender } = render('Dune  Messiah');
    await waitFor(() => expect(hook.current.searching).toBe(false));

    rerender({ q: ' dune messiah ' });
    expect(hook.current.searching).toBe(false);
    expect(hook.current.results).toHaveLength(1);
    expect(searchBooksMock).toHaveBeenCalledTimes(1);
    expect(searchBooksMock).toHaveBeenCalledWith('dune messiah');
  });

  it('keeps the latest results when an earlier search resolves last', async () => {
    let resolveFirst: (value: BookSearchResult[]) => void = () => {};
    searchBooksMock.mockImplementationOnce(
      () => new Promise((r) => (resolveFirst = r)),
    );
    const latest = [result('OL2W', 'Dune Messiah')];
    searchBooksMock.mockResolvedValueOnce(latest);

    const { result: hook, rerender } = render('dune');
    await waitFor(() => expect(searchBooksMock).toHaveBeenCalledTimes(1));

    rerender({ q: 'dune messiah' });
    await waitFor(() => expect(hook.current.results).toEqual(latest), {
      timeout: 2000,
    });

    await act(async () => resolveFirst([result('OL1W', 'Dune')]));
    expect(hook.current.results).toEqual(latest);
    expect(hook.current.searching).toBe(false);
  });

  it('exposes a failed search as an error with no results', async () => {
    searchBooksMock.mockRejectedValue(new Error('functions/unavailable'));

    const { result: hook } = render('dune');

    await waitFor(() => expect(hook.current.error).toBeDefined());
    expect(hook.current.results).toEqual([]);
    expect(hook.current.searching).toBe(false);
  });
});
