import { describe, it, expect } from 'vitest';
import { cn } from './cn';

// tailwind-merge classifies an unregistered text-* name as a colour, so every
// custom @theme namespace in index.css has to stay registered in cn.ts.
describe('cn', () => {
  it('keeps a colour token when a type-scale class is merged in', () => {
    expect(cn('bg-primary text-on-primary', 'text-body-sm')).toBe(
      'bg-primary text-on-primary text-body-sm',
    );
  });

  it('collapses two type-scale classes to the last', () => {
    expect(cn('text-body-sm', 'text-headline-md')).toBe('text-headline-md');
  });

  it('collapses two colour tokens to the last', () => {
    expect(cn('text-on-primary', 'text-on-surface')).toBe('text-on-surface');
  });

  it('keeps font family and font weight, which are different properties', () => {
    expect(cn('font-display', 'font-medium')).toBe('font-display font-medium');
  });

  it('collapses custom font families', () => {
    expect(cn('font-display', 'font-body')).toBe('font-body');
  });

  it('collapses custom animations against built-ins', () => {
    expect(cn('animate-accordion-down', 'animate-spin')).toBe('animate-spin');
  });
});
