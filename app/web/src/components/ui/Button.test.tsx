import { describe, it, expect } from 'vitest';
import { buttonClasses } from './Button';

describe('buttonClasses', () => {
  it('defaults to the primary variant at medium size', () => {
    const classes = buttonClasses();
    expect(classes).toContain('bg-primary');
    expect(classes).toContain('text-on-primary');
    expect(classes).toContain('text-body-md');
  });

  it('keeps the on-primary colour when a caller passes layout classes', () => {
    expect(buttonClasses({ size: 'sm' }, 'hidden md:inline-flex')).toContain(
      'text-on-primary',
    );
  });

  it('lets size own the type scale', () => {
    expect(buttonClasses({ size: 'sm' })).toContain('text-body-sm');
    expect(buttonClasses({ size: 'sm' })).not.toContain('text-body-md');
  });

  it('lets a caller override the variant colour', () => {
    const classes = buttonClasses({ variant: 'ghost' }, 'text-error');
    expect(classes).toContain('text-error');
    expect(classes).not.toContain('text-on-surface-variant');
  });
});
