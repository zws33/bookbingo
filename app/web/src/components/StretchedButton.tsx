import type { ReactNode } from 'react';
import { cn } from '../lib/cn.js';

interface StretchedButtonProps {
  onClick: (() => void) | undefined;
  className?: string;
  children: ReactNode;
}

/** Covers the nearest `relative` ancestor with its click area. */
export function StretchedButton({
  onClick,
  className,
  children,
}: StretchedButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'cursor-pointer text-left after:absolute after:inset-0 after:rounded-lg focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-primary',
        className,
      )}
    >
      {children}
    </button>
  );
}
