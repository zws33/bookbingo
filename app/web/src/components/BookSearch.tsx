import { useState, useEffect, useCallback } from 'react';

import { Input } from './ui/index.js';
import { useToast } from '../lib/ToastContext.js';
import { resolveBook } from '../lib/bookSearch.js';
import {
  MIN_QUERY_LENGTH,
  normalizeSearchQuery,
  useBookSearch,
} from '../hooks/useBookSearch.js';
import type { Book, BookSearchResult } from 'src/types/schemas.js';

interface BookSearchProps {
  /** The resolved book, not just its id: the caller renders it immediately. */
  onBookSelected: (book: Book) => void;
  onManualEntry: () => void;
}

export function BookSearch({ onBookSelected, onManualEntry }: BookSearchProps) {
  const [query, setQuery] = useState('');
  const [isSelecting, setIsSelecting] = useState(false);
  const { showError } = useToast();
  const {
    results,
    searching: isSearching,
    error: searchError,
  } = useBookSearch(query);

  useEffect(() => {
    if (searchError) showError('Search failed. Please try again.');
  }, [searchError, showError]);

  const handleSelect = useCallback(
    async (result: BookSearchResult) => {
      if (isSelecting) return;
      setIsSelecting(true);
      try {
        onBookSelected(await resolveBook(result.externalId));
      } catch {
        showError('Could not load book details. Please try again.');
      } finally {
        setIsSelecting(false);
      }
    },
    [isSelecting, onBookSelected, showError],
  );

  const handleManualEntry = useCallback(() => {
    onManualEntry();
  }, [onManualEntry]);

  return (
    <div className="space-y-3">
      <Input
        type="text"
        placeholder="Search by title or author..."
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        disabled={isSelecting}
        autoFocus
      />

      {isSearching && (
        <p className="py-2 text-center text-body-sm text-on-surface-variant">
          Searching...
        </p>
      )}

      {!isSearching && results.length > 0 && (
        <ul className="max-h-72 divide-y divide-outline-variant overflow-y-auto rounded-md border border-outline-variant">
          {results.map((r) => (
            <li key={r.externalId}>
              <button
                type="button"
                disabled={isSelecting}
                onClick={() => handleSelect(r)}
                className="flex w-full items-center gap-3 px-3 py-2 text-left transition-colors hover:bg-surface-container disabled:opacity-50"
              >
                {r.thumbnailUrl ? (
                  <img
                    src={r.thumbnailUrl}
                    alt=""
                    className="h-11 w-8 shrink-0 rounded-sm object-cover"
                    onError={(e) => {
                      (e.currentTarget as HTMLImageElement).style.display =
                        'none';
                    }}
                  />
                ) : (
                  <div className="h-11 w-8 shrink-0 rounded-sm bg-surface-container-high" />
                )}
                <div className="min-w-0">
                  <p className="truncate text-body-sm font-medium text-on-surface">
                    {r.title}
                  </p>
                  <p className="truncate text-body-xs text-on-surface-variant">
                    {r.author}
                    {r.publishedDate ? ` · ${r.publishedDate}` : ''}
                  </p>
                </div>
              </button>
            </li>
          ))}
        </ul>
      )}

      {isSelecting && (
        <p className="py-2 text-center text-body-sm text-on-surface-variant">
          Loading book details...
        </p>
      )}

      {!isSearching &&
        !isSelecting &&
        normalizeSearchQuery(query).length >= MIN_QUERY_LENGTH &&
        !searchError &&
        results.length === 0 && (
          <p className="py-2 text-center text-body-sm text-on-surface-variant">
            No results found.
          </p>
        )}

      <div className="pt-1 text-center">
        <button
          type="button"
          onClick={handleManualEntry}
          disabled={isSelecting}
          className="text-body-sm text-primary hover:text-on-primary-container disabled:opacity-50"
        >
          Enter manually instead
        </button>
      </div>
    </div>
  );
}
