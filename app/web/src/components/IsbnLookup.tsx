import { useEffect, useState } from 'react';

import { Button, Input } from './ui/index.js';
import { useToast } from '../lib/ToastContext.js';
import { errorCode } from '../lib/errorCode.js';
import { useIsbnLookup } from '../hooks/useIsbnLookup.js';
import type { Book } from 'src/types/schemas.js';

interface IsbnLookupProps {
  onBookSelected: (book: Book) => void;
  onManualEntry: () => void;
}

export function IsbnLookup({ onBookSelected, onManualEntry }: IsbnLookupProps) {
  const [input, setInput] = useState('');
  const { showError } = useToast();
  const { isValid, book, isLoading, error } = useIsbnLookup(input);

  const notFound =
    error !== undefined && errorCode(error).endsWith('not-found');

  useEffect(() => {
    if (error && !notFound) {
      showError('ISBN lookup failed. Please try again.');
    }
  }, [error, notFound, showError]);

  return (
    <div className="space-y-3">
      <Input
        type="text"
        inputMode="numeric"
        placeholder="Enter an ISBN-10 or ISBN-13..."
        value={input}
        onChange={(e) => setInput(e.target.value)}
        autoFocus
      />

      {input.trim() !== '' && !isValid && (
        <p className="text-body-xs text-on-surface-variant">
          Not a valid ISBN-10 or ISBN-13 yet.
        </p>
      )}

      {isLoading && (
        <p className="py-2 text-center text-body-sm text-on-surface-variant">
          Looking up book...
        </p>
      )}

      {notFound && (
        <p className="py-2 text-center text-body-sm text-on-surface-variant">
          No book found for that ISBN
        </p>
      )}

      {/* Open Library carries junk records, so a valid checksum can return an
          unrelated book; the user confirms before it is added. */}
      {book && !isLoading && (
        <div className="flex items-center gap-3 rounded-md border border-outline-variant px-3 py-2">
          {book.thumbnailUrl ? (
            <img
              src={book.thumbnailUrl}
              alt=""
              className="h-11 w-8 shrink-0 rounded-sm object-cover"
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).style.display = 'none';
              }}
            />
          ) : (
            <div className="h-11 w-8 shrink-0 rounded-sm bg-surface-container-high" />
          )}
          <div className="min-w-0 flex-1">
            <p className="truncate text-body-sm font-medium text-on-surface">
              {book.title}
            </p>
            <p className="truncate text-body-xs text-on-surface-variant">
              {book.author}
            </p>
          </div>
          <Button size="sm" onClick={() => onBookSelected(book)}>
            Add
          </Button>
        </div>
      )}

      <div className="pt-1 text-center">
        <button
          type="button"
          onClick={onManualEntry}
          className="text-body-sm text-primary hover:text-on-primary-container disabled:opacity-50"
        >
          Enter manually instead
        </button>
      </div>
    </div>
  );
}
