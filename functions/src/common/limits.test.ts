import { test, describe, expect } from 'vitest';
import { DomainError } from './errors.js';
import { requireCompleteScan } from './limits.js';

const docs = (count: number): readonly unknown[] =>
  Array.from({ length: count }, (_, index) => index);

describe('requireCompleteScan', () => {
  test('accepts a read that exactly fills the cap', () => {
    expect(() => requireCompleteScan('readings', docs(10), 10)).not.toThrow();
  });

  test('rejects the cap-plus-one read a caller fetches to detect truncation', () => {
    expect(() => requireCompleteScan('readings', docs(11), 10)).toThrow(
      expect.toSatisfy(
        (error: unknown) =>
          error instanceof DomainError &&
          error.kind === 'corrupt' &&
          error.details['collection'] === 'readings',
      ),
    );
  });
});
