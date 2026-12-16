import { test, describe } from 'node:test';
import assert from 'node:assert';
import { validateDistinctTags } from './validate.js';

const invalidInput = { name: 'DomainError', kind: 'invalid-input' };

describe('validateDistinctTags', () => {
  test('accepts an empty tag list', () => {
    assert.doesNotThrow(() => validateDistinctTags([]));
  });

  test('accepts distinct tags', () => {
    assert.doesNotThrow(() => validateDistinctTags(['a1', 'a2', 'a3']));
  });

  test('rejects the same tag twice', () => {
    assert.throws(() => validateDistinctTags(['a1', 'a1']), invalidInput);
  });

  // The vocabulary is the database's job: an unknown tag fails the foreign key.
  test('accepts a tag it cannot know is unknown', () => {
    assert.doesNotThrow(() => validateDistinctTags(['not-a-tag']));
  });

  // The cap is a database trigger on the scoring flag, not a list-length rule.
  test('does not apply the challenge tag cap', () => {
    assert.doesNotThrow(() =>
      validateDistinctTags(['a1', 'a2', 'a3', 'a4', 'a5']),
    );
  });
});
