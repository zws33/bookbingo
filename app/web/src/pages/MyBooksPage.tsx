import { useState, useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { useActiveChallenge } from '../challenge/ChallengeContext';
import { statusAllows } from '../challenge/permissions';
import { useWorkspace } from '../hooks/useWorkspace';
import { useInvalidateReadings } from '../hooks/useInvalidateReadings';
import { useToast } from '../lib/ToastContext';
import { createReading } from '../data/readings';
import { recommendTagPlan } from '../data/optimizer';
import { queryKeys } from '../lib/queryClient';
import { BookList } from '../components/BookList';
import { commitmentChip, commitmentHint } from '../lib/commitment';
import { ReadingEditor } from '../components/ReadingEditor';
import { TagPlanPreview } from '../components/TagPlanPreview';
import { BookSearch } from '../components/BookSearch';
import { IsbnLookup } from '../components/IsbnLookup';
import { ScoreDisplay } from '../components/ScoreDisplay';
import { Button, Dialog } from '../components/ui/index.js';
import { BookForm, type BookFormData } from '../components/BookForm';
import { log } from '@bookbingo/lib-util';
import { createManualBook } from '../lib/createManualBook';
import type { Book, Reading, TagPlan, Workspace } from '../types/schemas';
import { ReadingForm } from 'src/components/ReadingForm.js';
import { PlusIcon, SparklesIcon } from '../components/ui/icons.js';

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
  const [addMode, setAddMode] = useState<'search' | 'isbn'>('search');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [editing, setEditing] = useState<Reading | null>(null);
  const [plan, setPlan] = useState<TagPlan | null>(null);
  const [isPlanning, setPlanning] = useState(false);
  const { showSuccess, showError } = useToast();
  const { workspace, loading, error } = useWorkspace(challenge.id);
  const invalidate = useInvalidateReadings(challenge.id, userId);
  const queryClient = useQueryClient();

  const readings = workspace?.readings ?? [];
  const freebieHolder = readings.find((reading) => reading.isFreebie);

  // Derived here rather than in BookList: the eligible sets these read come
  // only from the workspace, which is this page's alone.
  const commitments = new Map(
    readings.map((reading) => [
      reading.id,
      { chip: commitmentChip(reading), hint: commitmentHint(reading) },
    ]),
  );

  const handleSuggest = async () => {
    setPlanning(true);
    try {
      setPlan(await recommendTagPlan({ challengeId: challenge.id }));
    } catch (err) {
      showError('Could not work out a plan');
      log.error('recommend tag plan', err);
    } finally {
      setPlanning(false);
    }
  };

  // applyTagPlan answers with the workspace it produced, so the page shows the
  // applied plan without a second round trip. The readings and score keys the
  // rest of the app reads are still stale, hence the invalidate.
  const handlePlanApplied = async (next: Workspace) => {
    queryClient.setQueryData(queryKeys.workspace(challenge.id), next);
    setPlan(null);
    await invalidate();
  };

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
        eligibleTagIds: data.tiles,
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
        eligibleTagIds: data.tiles,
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
        <header>
          <p className="text-label-caps uppercase text-primary">
            Private workspace
          </p>
          <h1 className="mt-2 font-display text-headline-lg text-on-surface">
            My Books
          </h1>
        </header>
        {workspace && (
          <ScoreDisplay
            breakdown={workspace.score}
            action={
              canAddBooks && readings.length > 0 ? (
                <Button onClick={handleSuggest} disabled={isPlanning}>
                  <SparklesIcon className="mr-1.5 h-4 w-4" />
                  {isPlanning ? 'Working...' : 'Suggest tiles'}
                </Button>
              ) : null
            }
          />
        )}
        <BookList
          challengeId={challenge.id}
          userId={userId}
          readings={readings}
          loading={loading}
          error={error}
          readOnly={!canAddBooks}
          commitments={commitments}
          onEdit={
            canAddBooks
              ? ({ id }) =>
                  setEditing(readings.find((r) => r.id === id) ?? null)
              : undefined
          }
        />
        {canAddBooks && (
          <div className="fixed right-4 bottom-20 md:hidden">
            <button
              onClick={() => setDialog({ kind: 'search' })}
              className="flex h-14 w-14 items-center justify-center rounded-full bg-primary text-on-primary shadow-lg transition-colors hover:bg-primary/90 focus:ring-2 focus:ring-primary focus:ring-offset-2 focus:outline-none"
              aria-label="Add book"
            >
              <PlusIcon className="h-8 w-8" />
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
          <div className="space-y-3">
            <div className="flex gap-2">
              <Button
                size="sm"
                variant={addMode === 'search' ? 'primary' : 'secondary'}
                aria-pressed={addMode === 'search'}
                onClick={() => setAddMode('search')}
              >
                Search
              </Button>
              <Button
                size="sm"
                variant={addMode === 'isbn' ? 'primary' : 'secondary'}
                aria-pressed={addMode === 'isbn'}
                onClick={() => setAddMode('isbn')}
              >
                ISBN
              </Button>
            </div>
            {addMode === 'search' ? (
              <BookSearch
                onBookSelected={handleBookSelected}
                onManualEntry={() => setDialog({ kind: 'manualEntry' })}
              />
            ) : (
              <IsbnLookup
                onBookSelected={handleBookSelected}
                onManualEntry={() => setDialog({ kind: 'manualEntry' })}
              />
            )}
          </div>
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
      {editing && workspace && (
        <ReadingEditor
          challengeId={challenge.id}
          reading={editing}
          tags={workspace.tags}
          tagCap={workspace.tagCap}
          freebieHolder={
            freebieHolder && freebieHolder.id !== editing.id
              ? { id: freebieHolder.id, title: freebieHolder.book.title }
              : undefined
          }
          onClose={() => setEditing(null)}
          onSaved={invalidate}
        />
      )}
      {plan && workspace && (
        <TagPlanPreview
          challengeId={challenge.id}
          plan={plan}
          readings={readings}
          tags={workspace.tags}
          onApplied={handlePlanApplied}
          onClose={() => setPlan(null)}
        />
      )}
    </>
  );
}
