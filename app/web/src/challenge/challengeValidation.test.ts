import { describe, it, expect } from 'vitest';
import {
  MAX_TAGS,
  validateLabels,
  validateName,
  validateTagCap,
} from './challengeValidation';

describe('validateName', () => {
  it('refuses a whitespace-only name', () => {
    expect(validateName('   ')).toBe('Give the challenge a name.');
  });

  it('refuses a name over 100 characters', () => {
    expect(validateName('x'.repeat(101))).toBe(
      'Keep the name under 100 characters.',
    );
  });

  it('accepts a name that trims into bounds', () => {
    expect(validateName('  2026 Book Bingo  ')).toBeUndefined();
  });
});

describe('validateTagCap', () => {
  it('refuses a cap below one', () => {
    expect(validateTagCap('0')).toBe(
      'The tag cap has to be a whole number of at least 1.',
    );
  });

  it('refuses a fractional cap', () => {
    expect(validateTagCap('1.5')).toBe(
      'The tag cap has to be a whole number of at least 1.',
    );
  });

  it('refuses a cap that is not a number', () => {
    expect(validateTagCap('three')).toBe(
      'The tag cap has to be a whole number of at least 1.',
    );
  });

  it('accepts a whole number at or above one', () => {
    expect(validateTagCap('3')).toBeUndefined();
  });
});

describe('validateLabels', () => {
  it('reports a blank line before counting', () => {
    expect(validateLabels(['Debut', '   '])).toBe(
      'Remove the blank lines, or fill them in.',
    );
  });

  it('reports a label over the column limit', () => {
    expect(validateLabels(['Debut', 'x'.repeat(101)])).toMatch(
      /is over 100 characters/,
    );
  });

  it('names the label that repeats, ignoring case', () => {
    expect(validateLabels(['Debut', 'Mystery', 'DEBUT'])).toBe(
      '“DEBUT” is listed twice. Tags differing only in case are the same tag.',
    );
  });

  it('refuses a single-tag vocabulary', () => {
    expect(validateLabels(['Debut'])).toBe(
      'A challenge needs at least 2 tags.',
    );
  });

  it('refuses a vocabulary past the cap', () => {
    const labels = Array.from(
      { length: MAX_TAGS + 1 },
      (_unused, index) => `Tag ${index}`,
    );
    expect(validateLabels(labels)).toBe('A challenge holds at most 200 tags.');
  });

  it('accepts two distinct labels', () => {
    expect(validateLabels(['Debut', 'Mystery'])).toBeUndefined();
  });
});
