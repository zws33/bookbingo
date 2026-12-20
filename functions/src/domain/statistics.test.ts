import { describe, test, expect } from 'vitest';
import { calculateTagCounts, harmonicSum } from './statistics.js';
import type { ScoringInput } from '@bookbingo/lib-types';

describe('Statistics Core', () => {
  describe('harmonicSum', () => {
    test('should return 0 for n <= 0', () => {
      expect(harmonicSum(0)).toBe(0);
      expect(harmonicSum(-1)).toBe(0);
    });

    test('should return 1 for n = 1', () => {
      expect(harmonicSum(1)).toBe(1);
    });

    test('should return 1.5 for n = 2', () => {
      expect(harmonicSum(2)).toBe(1.5);
    });

    test('should return correct value for n = 5', () => {
      const expected = 1 + 1 / 2 + 1 / 3 + 1 / 4 + 1 / 5;
      expect(Math.abs(harmonicSum(5) - expected)).toBeLessThan(1e-10);
    });
  });

  describe('calculateTagCounts', () => {
    test('should return an empty map for no books', () => {
      const inputs: ScoringInput[] = [];
      const tagCounts = calculateTagCounts(inputs);
      expect(tagCounts.size).toBe(0);
    });

    test('should correctly count tags from a list of books', () => {
      const inputs: ScoringInput[] = [
        { tags: ['t01', 't02'], isFreebie: false },
        { tags: ['t01', 't03'], isFreebie: false },
        { tags: ['t04'], isFreebie: false },
        { tags: ['t01'], isFreebie: false },
      ];
      const tagCounts = calculateTagCounts(inputs);
      expect(tagCounts.get('t01')).toBe(3);
      expect(tagCounts.get('t02')).toBe(1);
      expect(tagCounts.get('t03')).toBe(1);
      expect(tagCounts.get('t04')).toBe(1);
      expect(tagCounts.size).toBe(4);
    });
  });
});
