import { test, describe, expect } from 'vitest';
import { validateDistinctTags } from './validate.js';

const invalidInput = { name: 'DomainError', kind: 'invalid-input' };

describe('validateDistinctTags', () => {
  test('accepts an empty tag list', () => {
    expect(() => validateDistinctTags([])).not.toThrow();
  });

  test('accepts distinct tags', () => {
    expect(() => validateDistinctTags(['a1', 'a2', 'a3'])).not.toThrow();
  });

  test('rejects the same tag twice', () => {
    expect(() => validateDistinctTags(['a1', 'a1'])).toThrow(
      expect.objectContaining(invalidInput),
    );
  });

  // The vocabulary is the database's job: an unknown tag fails the foreign key.
  test('accepts a tag it cannot know is unknown', () => {
    expect(() => validateDistinctTags(['not-a-tag'])).not.toThrow();
  });

  // The cap is a database trigger on the scoring flag, not a list-length rule.
  test('does not apply the challenge tag cap', () => {
    expect(() =>
      validateDistinctTags(['a1', 'a2', 'a3', 'a4', 'a5']),
    ).not.toThrow();
  });
});
