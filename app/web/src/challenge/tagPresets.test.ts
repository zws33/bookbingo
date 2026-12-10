import { describe, it, expect } from 'vitest';
import { validateLabels } from './challengeValidation';
import { TAG_PRESETS, findPreset } from './tagPresets';

describe('TAG_PRESETS', () => {
  it('ships the 49-label 2026 card', () => {
    expect(findPreset('book-bingo-2026')?.labels).toHaveLength(49);
  });

  /** A preset the server would refuse is worse than no preset. */
  for (const preset of TAG_PRESETS) {
    it(`${preset.id} is a vocabulary the server accepts`, () => {
      expect(validateLabels(preset.labels)).toBeUndefined();
    });
  }

  it('has no unknown id', () => {
    expect(findPreset('nope')).toBeUndefined();
  });
});
