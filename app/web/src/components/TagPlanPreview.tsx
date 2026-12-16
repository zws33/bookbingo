import { useMemo, useState } from 'react';
import type { Tile } from '@bookbingo/lib-types';
import { log } from '@bookbingo/lib-util';
import { applyTagPlan } from '../data/optimizer';
import { errorCode } from '../lib/errorCode.js';
import { useToast } from '../lib/ToastContext';
import type { Reading, TagPlan, Workspace } from '../types/schemas';
import { Button, Dialog } from './ui/index.js';

interface TagPlanPreviewProps {
  challengeId: string;
  plan: TagPlan;
  readings: Reading[];
  tags: Tile[];
  onApplied: (workspace: Workspace) => Promise<void> | void;
  onClose: () => void;
}

interface ChangedBook {
  readingId: string;
  title: string;
  removed: string[];
  added: string[];
  kept: string[];
  wasEmpty: boolean;
}

export function TagPlanPreview({
  challengeId,
  plan,
  readings,
  tags,
  onApplied,
  onClose,
}: TagPlanPreviewProps) {
  const [isApplying, setApplying] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const { showSuccess } = useToast();

  const { changed, freebieTitle } = useMemo(() => {
    const byId = new Map(tags.map((tag) => [tag.id, tag.name]));
    const name = (id: string) => byId.get(id) ?? id;
    const readingById = new Map(readings.map((r) => [r.id, r]));

    const changed: ChangedBook[] = [];
    for (const entry of plan.entries) {
      const reading = readingById.get(entry.readingId);
      if (!reading) continue;
      const before = reading.scoringTagIds;
      const after = entry.scoringTagIds;
      const removed = before.filter((id) => !after.includes(id));
      const added = after.filter((id) => !before.includes(id));
      if (removed.length === 0 && added.length === 0) continue;
      changed.push({
        readingId: entry.readingId,
        title: reading.book.title,
        removed: removed.map(name),
        added: added.map(name),
        kept: before.filter((id) => after.includes(id)).map(name),
        wasEmpty: before.length === 0,
      });
    }

    const holder =
      plan.freebieReadingId === null
        ? null
        : (readingById.get(plan.freebieReadingId)?.book.title ?? null);

    return { changed, freebieTitle: holder };
  }, [plan, readings, tags]);

  const delta = plan.score.score - plan.currentScore.score;
  const freebieMoved =
    plan.freebieReadingId !== (readings.find((r) => r.isFreebie)?.id ?? null);
  const hasChanges = changed.length > 0 || freebieMoved;

  const handleApply = async () => {
    setApplying(true);
    setFailure(null);
    try {
      const workspace = await applyTagPlan({
        challengeId,
        entries: plan.entries,
        freebieReadingId: plan.freebieReadingId,
      });
      await onApplied(workspace);
      showSuccess(`Plan applied — ${plan.score.score.toFixed(2)} points`);
      onClose();
    } catch (error) {
      log.error('apply tag plan', error);
      setFailure(
        `Could not apply the plan (${errorCode(error)}). Nothing changed.`,
      );
    } finally {
      setApplying(false);
    }
  };

  return (
    <Dialog isOpen onClose={onClose} title="Suggested tile plan">
      <p className="text-body-sm text-on-surface-variant">
        Optimized across your whole collection from your could-count-for notes.
      </p>

      <div className="mt-4 rounded-lg border border-outline-variant bg-surface-container-low p-4">
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <span className="text-label-caps uppercase text-on-surface-variant">
            Current
          </span>
          <span className="font-display text-headline-sm text-on-surface">
            {plan.currentScore.score.toFixed(2)}
          </span>
          <span aria-hidden className="text-on-surface-variant">
            →
          </span>
          <span className="text-label-caps uppercase text-on-surface-variant">
            Proposed
          </span>
          <span className="font-display text-headline-sm text-primary">
            {plan.score.score.toFixed(2)}
          </span>
          <span
            className={
              delta >= 0
                ? 'rounded-full bg-primary px-2 py-0.5 text-body-xs text-on-primary'
                : 'rounded-full bg-error-container px-2 py-0.5 text-body-xs text-on-error-container'
            }
          >
            {delta >= 0 ? '+' : ''}
            {delta.toFixed(2)} pts
          </span>
        </div>
        {freebieTitle && (
          <p className="mt-2 text-body-sm text-on-surface-variant">
            Freebie assigned to: <strong>{freebieTitle}</strong>
          </p>
        )}
      </div>

      {!hasChanges ? (
        <p className="mt-4 text-body-md text-on-surface">
          Your tiles are already the best arrangement we found. Nothing to
          change.
        </p>
      ) : (
        <div className="mt-4">
          <h4 className="text-label-caps uppercase text-on-surface-variant">
            Changed books ({changed.length})
          </h4>
          <p className="mt-1 text-body-xs text-on-surface-variant">
            Only books whose counting tiles would change.
          </p>
          <ul className="mt-2 divide-y divide-outline-variant">
            {changed.map((book) => (
              <li key={book.readingId} className="py-3">
                <p className="font-display text-body-md text-on-surface">
                  {book.title}
                </p>
                {book.wasEmpty && (
                  <p className="text-body-xs text-on-surface-variant">
                    Previously: not counting yet
                  </p>
                )}
                <div className="mt-1 flex flex-wrap gap-1">
                  {book.removed.map((tileName) => (
                    <span
                      key={`-${tileName}`}
                      className="rounded-sm bg-error-container px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-on-error-container line-through"
                    >
                      {tileName}
                    </span>
                  ))}
                  {book.added.map((tileName) => (
                    <span
                      key={`+${tileName}`}
                      className="rounded-sm bg-primary px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-on-primary"
                    >
                      + {tileName}
                    </span>
                  ))}
                  {book.kept.map((tileName) => (
                    <span
                      key={`=${tileName}`}
                      className="rounded-sm border border-outline-variant px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-on-surface-variant"
                    >
                      {tileName}
                    </span>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {failure && (
        <p role="alert" className="mt-3 text-body-sm text-error">
          {failure}
        </p>
      )}

      <div className="mt-6 flex justify-end gap-3 border-t border-outline-variant pt-4">
        <Button variant="ghost" onClick={onClose} disabled={isApplying}>
          {hasChanges ? 'Discard' : 'Close'}
        </Button>
        {hasChanges && (
          <Button onClick={handleApply} disabled={isApplying}>
            {isApplying ? 'Applying...' : 'Apply whole plan'}
          </Button>
        )}
      </div>
    </Dialog>
  );
}
