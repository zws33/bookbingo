import { useState, useMemo } from 'react';
import type { PublicReading } from '../types/schemas';
import { BookCard } from './BookCard';
import { BookRow } from './BookRow';
import { Dialog, AlertDialog, ToggleGroup } from './ui/index.js';
import { EmptyState } from './EmptyState';
import { SearchFilter } from './SearchFilter';
import { useToast } from '../lib/ToastContext';
import { deleteReading } from '../data/readings';
import { log } from '@bookbingo/lib-util';
import { PageStatus } from './PageStatus';
import { useInvalidateReadings } from '../hooks/useInvalidateReadings';
import { useTileCatalog } from '../hooks/useTileCatalog';
import { toTileLabels } from '../lib/tileLabel';
import { GridIcon, ListIcon } from './ui/icons.js';
import type { CommitmentChip } from '../lib/commitment';

interface BookListProps {
  challengeId: string;
  userId: string;
  readings: PublicReading[];
  loading: boolean;
  error?: Error | undefined;
  readOnly?: boolean;
  /**
   * Hands a click to the caller's editor, which then owns detail and delete.
   * Unset on another member's shelf, where the built-in dialog shows the book
   * and nothing else.
   */
  onEdit?: ((reading: PublicReading) => void) | undefined;
  /**
   * Counting state by reading id. Only the owner's page has the eligible sets
   * this is derived from, so another member's shelf passes nothing.
   */
  commitments?:
    | ReadonlyMap<string, { chip: CommitmentChip; hint?: string | undefined }>
    | undefined;
}

export function BookList({
  challengeId,
  userId,
  readings,
  loading,
  error,
  readOnly = false,
  onEdit,
  commitments,
}: BookListProps) {
  const [viewMode, setViewMode] = useState<'cards' | 'list'>('cards');
  const [authorFilter, setAuthorFilter] = useState('');
  const [selectedReading, setSelectedReading] = useState<PublicReading | null>(
    null,
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const { showSuccess, showError: showErrorToast } = useToast();

  const invalidateReadings = useInvalidateReadings(challengeId, userId);
  const { getTileById } = useTileCatalog();

  const filteredReadings = useMemo(() => {
    if (!authorFilter.trim()) return readings;
    const filter = authorFilter.toLowerCase();
    return readings.filter((r) => r.book.author.toLowerCase().includes(filter));
  }, [readings, authorFilter]);

  const handleDelete = async () => {
    if (!selectedReading) return;
    setIsSubmitting(true);
    try {
      await deleteReading({ challengeId, readingId: selectedReading.id });
      await invalidateReadings();
      showSuccess('Book deleted successfully');
      setShowDeleteConfirm(false);
      setSelectedReading(null);
    } catch (err) {
      showErrorToast('Failed to delete book');
      log.error('Delete book error:', err);
    } finally {
      setIsSubmitting(false);
    }
  };

  if (loading || error) {
    return <PageStatus loading={loading} error={error} />;
  }

  if (readings.length === 0) {
    return <EmptyState />;
  }

  const selectedBook = {
    title: selectedReading?.book.title ?? '',
    author: selectedReading?.book.author ?? '',
  };

  const isCards = viewMode === 'cards';
  const ItemComponent = isCards ? BookCard : BookRow;

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <div className="flex-1">
          <SearchFilter value={authorFilter} onChange={setAuthorFilter} />
        </div>
        <ToggleGroup.Root
          type="single"
          value={viewMode}
          onValueChange={(value) => {
            if (value) setViewMode(value as 'cards' | 'list');
          }}
        >
          <ToggleGroup.Item
            value="cards"
            aria-label="Card view"
            title="Card view"
          >
            <GridIcon />
          </ToggleGroup.Item>
          <ToggleGroup.Item
            value="list"
            aria-label="List view"
            title="List view"
          >
            <ListIcon />
          </ToggleGroup.Item>
        </ToggleGroup.Root>
      </div>

      {filteredReadings.length === 0 ? (
        <div role="status" className="text-center py-8 text-on-surface-variant">
          No books match your filter.
        </div>
      ) : (
        <div
          className={
            isCards
              ? 'grid gap-4 sm:grid-cols-2'
              : 'divide-y divide-outline-variant bg-surface-container-lowest rounded-lg'
          }
        >
          {filteredReadings.map((reading) => (
            <ItemComponent
              key={reading.id}
              bookTitle={reading.book.title}
              bookAuthor={reading.book.author}
              thumbnailUrl={reading.book.thumbnailUrl}
              tiles={toTileLabels(reading.scoringTagIds, getTileById)}
              isFreebie={reading.isFreebie}
              status={commitments?.get(reading.id)?.chip}
              hint={commitments?.get(reading.id)?.hint}
              onClick={() =>
                onEdit ? onEdit(reading) : setSelectedReading(reading)
              }
              readOnly={readOnly}
            />
          ))}
        </div>
      )}

      <Dialog
        isOpen={!onEdit && !!selectedReading && !showDeleteConfirm}
        onClose={() => setSelectedReading(null)}
        title={selectedBook.title}
      >
        <p className="text-body-md text-on-surface-variant">
          {selectedBook.author}
        </p>
        {!readOnly && (
          <div className="mt-4 flex justify-center border-t border-outline-variant pt-4">
            <button
              type="button"
              onClick={() => setShowDeleteConfirm(true)}
              className="text-body-sm text-error hover:text-error/90"
              disabled={isSubmitting}
            >
              Delete this reading
            </button>
          </div>
        )}
      </Dialog>

      <AlertDialog
        isOpen={showDeleteConfirm}
        onClose={() => setShowDeleteConfirm(false)}
        onConfirm={handleDelete}
        title="Delete Book"
        message={`Are you sure you want to delete "${selectedBook.title}"? This action cannot be undone.`}
        confirmLabel="Delete"
      />
    </div>
  );
}
