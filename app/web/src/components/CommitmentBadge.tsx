import { cn } from '../lib/cn.js';
import type { CommitmentChip } from '../lib/commitment';

const TONE_CLASSES: Record<CommitmentChip['tone'], string> = {
  planned:
    'border-outline-variant bg-surface-container text-on-surface-variant',
  idle: 'border-outline-variant text-on-surface-variant',
  partial: 'border-primary/40 text-primary',
  full: 'border-primary bg-primary text-on-primary',
};

export function CommitmentBadge({
  chip,
  className,
}: {
  chip: CommitmentChip;
  className?: string;
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-sm border px-1.5 py-0.5',
        'text-[10px] font-semibold uppercase leading-none tracking-wide',
        TONE_CLASSES[chip.tone],
        className,
      )}
    >
      {chip.label}
    </span>
  );
}
