import { useState } from 'react';
import type { Tile } from '@bookbingo/lib-types';
import { log } from '@bookbingo/lib-util';
import {
  deleteReading,
  moveFreebie,
  replaceEligibleTags,
  replaceScoringTags,
  setReadingCompletion,
} from '../data/readings';
import { isCompleted } from '../lib/commitment';
import { errorCode } from '../lib/errorCode.js';
import { useToast } from '../lib/ToastContext';
import type { Reading } from '../types/schemas';
import { TileSelector } from './TileSelector';
import { AlertDialog, Button, Dialog } from './ui/index.js';

interface ReadingEditorProps {
  challengeId: string;
  reading: Reading;
  tags: Tile[];
  tagCap: number;
  /** The book holding the freebie, when another one does. */
  freebieHolder?: { id: string; title: string } | undefined;
  onClose: () => void;
  onSaved: () => Promise<void> | void;
}

const sameSet = (a: string[], b: string[]) =>
  a.length === b.length && a.every((id) => b.includes(id));

/** The message a rejected write carries, falling back to its code. */
function failureMessage(error: unknown, fallback: string): string {
  const message = (error as { message?: unknown } | null)?.message;
  return typeof message === 'string' && message.length > 0
    ? message
    : `${fallback} (${errorCode(error)})`;
}

export function ReadingEditor({
  challengeId,
  reading,
  tags,
  tagCap,
  freebieHolder,
  onClose,
  onSaved,
}: ReadingEditorProps) {
  const [eligible, setEligible] = useState<string[]>(reading.eligibleTagIds);
  const [counting, setCounting] = useState<string[]>(reading.scoringTagIds);
  const [isFreebie, setIsFreebie] = useState(reading.isFreebie);
  const [completed, setCompleted] = useState(isCompleted(reading));
  const [dropped, setDropped] = useState<string[]>([]);
  const [failure, setFailure] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isConfirmingDelete, setConfirmingDelete] = useState(false);
  const { showSuccess, showError } = useToast();

  const byId = new Map(tags.map((tag) => [tag.id, tag]));
  const eligibleTiles = eligible
    .map((id) => byId.get(id))
    .filter((tile): tile is Tile => tile !== undefined);

  // A tile has to be eligible before it can count, so dropping one from the
  // eligible set takes its selection with it. Named here rather than left for
  // the server, which would answer with a selection the member did not make.
  const handleEligibleChange = (next: string[]) => {
    const lost = counting.filter((id) => !next.includes(id));
    setEligible(next);
    if (lost.length > 0) {
      setCounting(counting.filter((id) => next.includes(id)));
      setDropped(lost.map((id) => byId.get(id)?.name ?? id));
    }
  };

  const handleFreebieChange = (next: boolean) => {
    setIsFreebie(next);
    // Leaving the cap behind cannot keep a selection the cap forbids.
    if (!next && counting.length > tagCap) {
      setCounting(counting.slice(0, tagCap));
      setDropped(counting.slice(tagCap).map((id) => byId.get(id)?.name ?? id));
    }
  };

  // Marking unread would strand a claim the server refuses to keep, so the
  // selection goes first and the member sees what they gave up.
  const handleCompletionChange = (next: boolean) => {
    setCompleted(next);
    if (!next && counting.length > 0) {
      setDropped(counting.map((id) => byId.get(id)?.name ?? id));
      setCounting([]);
    }
  };

  const handleSave = async () => {
    setIsSaving(true);
    setFailure(null);
    try {
      const completionChanged = completed !== isCompleted(reading);
      // Reading it comes before claiming tiles; giving the claim up comes
      // before un-reading it. The server refuses either order inverted.
      if (completionChanged && completed) {
        await setReadingCompletion({
          challengeId,
          readingId: reading.id,
          completed: true,
        });
      }
      const freebieChanged = isFreebie !== reading.isFreebie;
      // Taking the freebie first lifts the cap before the selection that needs
      // it; giving it up last keeps the reading under the cap at the moment it
      // loses the exemption. Either order inverted is rejected by a trigger.
      if (freebieChanged && isFreebie) {
        await moveFreebie({ challengeId, readingId: reading.id });
      }
      if (!sameSet(eligible, reading.eligibleTagIds)) {
        await replaceEligibleTags({
          challengeId,
          readingId: reading.id,
          tagIds: eligible,
        });
      }
      if (!sameSet(counting, reading.scoringTagIds)) {
        await replaceScoringTags({
          challengeId,
          readingId: reading.id,
          tagIds: counting,
        });
      }
      if (freebieChanged && !isFreebie) {
        await moveFreebie({ challengeId, readingId: null });
      }
      if (completionChanged && !completed) {
        await setReadingCompletion({
          challengeId,
          readingId: reading.id,
          completed: false,
        });
      }
      await onSaved();
      showSuccess('Saved');
      onClose();
    } catch (error) {
      log.error('reading editor save', error);
      setFailure(failureMessage(error, 'Could not save your changes'));
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async () => {
    setIsSaving(true);
    try {
      await deleteReading({ challengeId, readingId: reading.id });
      await onSaved();
      showSuccess('Book deleted');
      onClose();
    } catch (error) {
      log.error('reading editor delete', error);
      showError('Failed to delete book');
    } finally {
      setIsSaving(false);
      setConfirmingDelete(false);
    }
  };

  // The server's budget is the cap or the eligible set, whichever is smaller,
  // so the editor counts against the same number the card shows.
  const budget = isFreebie
    ? eligible.length
    : Math.min(tagCap, eligible.length);
  const atCap = !isFreebie && counting.length >= budget;

  return (
    <>
      <Dialog
        isOpen={!isConfirmingDelete}
        onClose={onClose}
        title={reading.book.title}
      >
        <p className="text-body-sm text-on-surface-variant">
          {reading.book.author}
        </p>

        <div className="mt-4 space-y-4">
          <TileSelector
            label="Could count for"
            helperText="Your private notes on eligible tiles (unlimited). Does not affect score."
            selectedTiles={eligible}
            onChange={handleEligibleChange}
            options={tags}
            countLabel={`${eligible.length} picked`}
          />

          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              checked={completed}
              onChange={(e) => handleCompletionChange(e.target.checked)}
              disabled={isSaving}
              className="mt-0.5 h-4 w-4 rounded-sm border-outline text-primary focus:ring-primary"
            />
            <span className="text-body-sm text-on-surface">
              I have read this book
              <span className="block text-body-xs text-on-surface-variant">
                {completed
                  ? 'It can count toward your score.'
                  : 'A planned book counts for nothing until you mark it read.'}
              </span>
            </span>
          </label>

          {completed && (
            <div className="rounded-lg bg-primary-container/30 p-3">
              <TileSelector
                label="Counting for score"
                helperText="Only these count. Pick from the tiles above."
                selectedTiles={counting}
                onChange={setCounting}
                options={eligibleTiles}
                cap={isFreebie ? undefined : tagCap}
                countLabel={
                  isFreebie
                    ? `${counting.length} counting (unlimited)`
                    : `${counting.length} of ${budget} counting`
                }
                capReason={
                  atCap ? 'Deselect one to count a different tile.' : undefined
                }
                searchable={false}
              />
            </div>
          )}

          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              checked={isFreebie}
              onChange={(e) => handleFreebieChange(e.target.checked)}
              disabled={isSaving}
              className="mt-0.5 h-4 w-4 rounded-sm border-outline text-primary focus:ring-primary"
            />
            <span className="text-body-sm text-on-surface">
              Use my freebie on this book
              <span className="block text-body-xs text-on-surface-variant">
                {isFreebie
                  ? 'This book ignores the tile cap.'
                  : freebieHolder
                    ? `${freebieHolder.title} holds your freebie and will lose it.`
                    : 'One book per challenge may ignore the tile cap.'}
              </span>
            </span>
          </label>

          {dropped.length > 0 && (
            <p className="text-body-xs text-on-surface-variant">
              {dropped.join(', ')} stopped counting.
            </p>
          )}

          {failure && (
            <p role="alert" className="text-body-sm text-error">
              {failure}
            </p>
          )}
        </div>

        <div className="mt-6 flex items-center justify-between gap-3 border-t border-outline-variant pt-4">
          <button
            type="button"
            onClick={() => setConfirmingDelete(true)}
            className="text-body-sm text-error hover:text-error/90"
            disabled={isSaving}
          >
            Delete book
          </button>
          <div className="flex gap-3">
            <Button variant="ghost" onClick={onClose} disabled={isSaving}>
              Cancel
            </Button>
            <Button onClick={handleSave} disabled={isSaving}>
              {isSaving ? 'Saving...' : 'Save changes'}
            </Button>
          </div>
        </div>
      </Dialog>

      <AlertDialog
        isOpen={isConfirmingDelete}
        onClose={() => setConfirmingDelete(false)}
        onConfirm={handleDelete}
        title="Delete book"
        message={`Delete "${reading.book.title}"? This cannot be undone.`}
        confirmLabel="Delete"
      />
    </>
  );
}
