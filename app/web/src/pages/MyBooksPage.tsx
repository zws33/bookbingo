import { useState, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useActiveChallenge } from '../challenge/ChallengeContext';
import { statusAllows } from '../challenge/permissions';
import { useReadings } from '../hooks/useReadings';
import { useInvalidateReadings } from '../hooks/useInvalidateReadings';
import { useToast } from '../lib/ToastContext';
import { createReading } from '../data/readings';
import { BookList } from '../components/BookList';
import { BookSearch } from '../components/BookSearch';
import { ScoreDisplay } from '../components/ScoreDisplay';
import { Dialog } from '../components/ui/index.js';
import { BookForm, type BookFormData } from '../components/BookForm';
import { log } from '@bookbingo/lib-util';
import { createManualBook } from '../lib/createManualBook';
import type { Book } from '../types/schemas';
import { ReadingForm } from 'src/components/ReadingForm.js';
import { useScore } from 'src/hooks/useScore.js';

interface MyBooksPageProps {
  userId: string;
}

type DialogState =
  | { kind: 'search' }
  | { kind: 'readingForm'; book: Book }
  | { kind: 'manualEntry' }
  | null;

export function MyBooksPage({ userId }: MyBooksPageProps) {
  const { challenge } = useActiveChallenge();
  const canAddBooks = statusAllows(challenge.status, 'readingWrite');
  const [chosenDialog, setDialog] = useState<DialogState>(null);
  const [searchParams, setSearchParams] = useSearchParams();
  // The top bar's Log Book links here with `?log=1`. Derived rather than
  // copied into state, so a second click while already on this page works.
  const dialog: DialogState =
    chosenDialog ??
    (canAddBooks && searchParams.get('log') === '1'
      ? { kind: 'search' }
      : null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const { showSuccess, showError } = useToast();
  const {
    readings,
    loading: readingsLoading,
    error: readingsError,
  } = useReadings(challenge.id, userId);
  const {
    score,
    loading: scoreLoading,
    error: scoreError,
  } = useScore(challenge.id, userId);
  const invalidate = useInvalidateReadings(challenge.id, userId);

  // The search callable returns the whole book, so the form renders at once.
  const handleBookSelected = useCallback((book: Book) => {
    setDialog({ kind: 'readingForm', book });
  }, []);

  const handleAddModalClose = useCallback(() => {
    setDialog(null);
    setSearchParams(
      (params) => {
        params.delete('log');
        return params;
      },
      { replace: true },
    );
  }, [setSearchParams]);

  // Reached only when catalog search finds nothing, so there is no enrichment
  // to attach. createManualBook is the only writer of /books on this path.
  const handleAddBook = async (data: BookFormData) => {
    setIsSubmitting(true);
    try {
      const book = await createManualBook(
        data.title,
        data.author,
        data.thumbnailUrl ?? null,
      );
      await createReading({
        challengeId: challenge.id,
        bookId: book.id,
        tagIds: data.tiles,
        isFreebie: data.isFreebie,
      });
      await invalidate();
      showSuccess('Book added successfully');
      handleAddModalClose();
    } catch (err) {
      showError('Failed to add book');
      log.error('Add book error:', err);
    } finally {
      setIsSubmitting(false);
    }
  };

  const submitReadingData = async (data: {
    tiles: string[];
    isFreebie: boolean;
  }) => {
    if (dialog?.kind !== 'readingForm') return;
    setIsSubmitting(true);
    try {
      await createReading({
        challengeId: challenge.id,
        bookId: dialog.book.id,
        tagIds: data.tiles,
        isFreebie: data.isFreebie,
      });
      await invalidate();
      showSuccess('Book added successfully');
      handleAddModalClose();
    } catch (err) {
      showError('Failed to add book');
      log.error('Add book error:', err);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <>
      <div className="space-y-6">
        {!scoreLoading && !scoreError && <ScoreDisplay breakdown={score} />}
        <BookList
          challengeId={challenge.id}
          userId={userId}
          readings={readings}
          loading={readingsLoading}
          error={readingsError}
          readOnly={!canAddBooks}
        />
        {canAddBooks && (
          <div className="fixed right-4 bottom-20 sm:right-8">
            <button
              onClick={() => setDialog({ kind: 'search' })}
              className="flex h-14 w-14 items-center justify-center rounded-full bg-primary text-on-primary shadow-lg transition-colors hover:bg-primary/90 focus:ring-2 focus:ring-primary focus:ring-offset-2 focus:outline-none"
              aria-label="Add book"
            >
              <svg
                className="h-8 w-8"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M12 4v16m8-8H4"
                />
              </svg>
            </button>
          </div>
        )}
      </div>
      <Dialog
        isOpen={dialog !== null}
        onClose={handleAddModalClose}
        title="Add New Book"
      >
        {dialog?.kind === 'search' && (
          <BookSearch
            onBookSelected={handleBookSelected}
            onManualEntry={() => setDialog({ kind: 'manualEntry' })}
          />
        )}
        {dialog?.kind === 'readingForm' && (
          <ReadingForm
            initialData={{
              title: dialog.book.title,
              author: dialog.book.author,
              tiles: [],
              isFreebie: false,
            }}
            onSubmit={submitReadingData}
            onCancel={handleAddModalClose}
            isSubmitting={isSubmitting}
          />
        )}
        {dialog?.kind === 'manualEntry' && (
          <BookForm
            identityLocked={false}
            collectCover
            onSubmit={handleAddBook}
            onCancel={handleAddModalClose}
            isSubmitting={isSubmitting}
          />
        )}
      </Dialog>
    </>
  );
}
