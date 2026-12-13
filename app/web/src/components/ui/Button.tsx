import { cva, type VariantProps } from 'class-variance-authority';
import { type ComponentPropsWithRef } from 'react';
import { cn } from '../../lib/cn.js';
import { Spinner } from './Spinner.js';

// Size owns the type scale so call sites never pass a text-* class. A caller's
// `text-body-sm` would otherwise be merged against the variant's `text-on-*`
// colour and evict it, because both are `text-*` utilities.
const button = cva('inline-flex items-center gap-2 rounded-lg', {
  variants: {
    variant: {
      primary:
        'bg-primary text-on-primary hover:bg-primary/90 disabled:opacity-50 disabled:cursor-not-allowed',
      secondary:
        'bg-surface-container-high text-on-surface hover:bg-surface-container-highest disabled:opacity-50 disabled:cursor-not-allowed',
      ghost: 'text-on-surface-variant hover:text-on-surface',
      danger:
        'bg-error text-on-error hover:bg-error/90 disabled:opacity-50 disabled:cursor-not-allowed',
      outline:
        'border border-outline text-on-surface-variant hover:bg-surface-container hover:text-on-surface disabled:opacity-50 disabled:cursor-not-allowed',
    },
    size: {
      sm: 'px-3 py-1.5 text-body-sm',
      md: 'px-4 py-2 text-body-md',
    },
  },
  defaultVariants: { variant: 'primary', size: 'md' },
});

type ButtonVariants = VariantProps<typeof button>;
export type ButtonVariant = NonNullable<ButtonVariants['variant']>;
export type ButtonSize = NonNullable<ButtonVariants['size']>;

export interface ButtonProps
  extends ComponentPropsWithRef<'button'>, ButtonVariants {
  loading?: boolean;
}

/**
 * The same classes for an element that has to be an anchor — a `Link` that
 * navigates, where a button with an onClick would lose middle-click and
 * open-in-new-tab.
 */
export function buttonClasses(
  variants?: ButtonVariants,
  className?: string,
): string {
  return cn(button(variants), className);
}

export function Button({
  variant,
  size,
  loading,
  className,
  disabled,
  children,
  ref,
  ...props
}: ButtonProps) {
  return (
    <button
      ref={ref}
      className={buttonClasses({ variant, size }, className)}
      disabled={disabled || loading}
      {...props}
    >
      {loading && <Spinner className="w-4 h-4" />}
      {children}
    </button>
  );
}
