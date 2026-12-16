import type { Reading } from '../types/schemas';

export type CommitmentTone = 'planned' | 'idle' | 'partial' | 'full';

export interface CommitmentChip {
  label: string;
  tone: CommitmentTone;
}

export function isCompleted(reading: { readAt?: Date | undefined }): boolean {
  return reading.readAt !== undefined;
}

/**
 * Completion comes first because scoring answers to it: an unread book cannot
 * claim a tile, whatever its eligible set says. Below that, the two tag sets
 * place the reading on the gradient from read to claimed.
 */
export function commitmentChip(reading: Reading): CommitmentChip {
  if (!isCompleted(reading)) {
    return { label: 'Planned', tone: 'planned' };
  }

  const counting = reading.scoringTagIds.length;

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
  if (!isCompleted(reading)) return 'Mark as read to count it';
  if (reading.eligibleTagIds.length === 0) return 'No tiles picked yet';
  if (reading.scoringTagIds.length === 0) return 'No counting tiles assigned';
  return undefined;
}
