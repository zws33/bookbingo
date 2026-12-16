import type { Reading } from '../types/schemas';

export type CommitmentTone = 'queued' | 'idle' | 'partial' | 'full';

export interface CommitmentChip {
  label: string;
  tone: CommitmentTone;
}

/**
 * `commitment` reports `candidate` both for a book with nothing recorded
 * against it and for one with eligible tiles but no claim. The two are
 * different places in the member's pipeline, so the chip separates them on
 * `eligibleTagIds` rather than reading `commitment`.
 */
export function commitmentChip(reading: Reading): CommitmentChip {
  const counting = reading.scoringTagIds.length;

  if (reading.eligibleTagIds.length === 0) {
    return { label: 'Want to read', tone: 'queued' };
  }
  if (reading.isFreebie) {
    return {
      label: `${counting} counting (unlimited)`,
      tone: counting === 0 ? 'idle' : 'full',
    };
  }
  if (counting === 0) {
    return { label: 'Not counting yet', tone: 'idle' };
  }
  return {
    label: `${counting} of ${reading.tagBudget} counting`,
    tone: counting >= reading.tagBudget ? 'full' : 'partial',
  };
}

/** Sits under the title on a card, where the chip alone is too terse. */
export function commitmentHint(reading: Reading): string | undefined {
  if (reading.eligibleTagIds.length === 0) return 'Queued in your library';
  if (reading.scoringTagIds.length === 0) return 'No counting tiles assigned';
  return undefined;
}
