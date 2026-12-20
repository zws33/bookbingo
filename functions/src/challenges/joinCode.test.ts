import { test, describe, expect } from 'vitest';
import {
  JOIN_CODE_LENGTH,
  generateJoinCode,
  normalizeJoinCode,
} from './joinCode.js';

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const SAMPLE = Array.from({ length: 2000 }, generateJoinCode);

describe('generateJoinCode', () => {
  test(`is ${JOIN_CODE_LENGTH} characters`, () => {
    for (const code of SAMPLE) {
      expect(code.length).toBe(JOIN_CODE_LENGTH);
    }
  });

  test('uses only the Crockford alphabet', () => {
    for (const code of SAMPLE) {
      for (const character of code) {
        expect(ALPHABET, `unexpected ${character}`).toContain(character);
      }
    }
  });

  test('never emits the characters the alphabet omits', () => {
    for (const code of SAMPLE) {
      expect(code).not.toMatch(/[ILOU]/);
    }
  });

  test('does not repeat itself across a sample', () => {
    expect(new Set(SAMPLE).size).toBe(SAMPLE.length);
  });

  test('reaches every position of the alphabet, so no bits are stuck', () => {
    const seen = new Set(SAMPLE.join(''));
    expect(seen.size).toBe(ALPHABET.length);
  });

  test('draws every character position from the full alphabet', () => {
    for (let index = 0; index < JOIN_CODE_LENGTH; index += 1) {
      const seen = new Set(SAMPLE.map((code) => code[index]));
      expect(
        seen.size,
        `position ${index} only produced ${seen.size} distinct characters`,
      ).toBeGreaterThan(ALPHABET.length / 2);
    }
  });
});

describe('normalizeJoinCode', () => {
  test('uppercases', () => {
    expect(normalizeJoinCode('abcdef23')).toBe('ABCDEF23');
  });

  test('reads O as zero', () => {
    expect(normalizeJoinCode('OOPS1234')).toBe('00PS1234');
  });

  test('reads I and L as one', () => {
    expect(normalizeJoinCode('ILL23456')).toBe('11123456');
  });

  test('drops separators and surrounding space', () => {
    expect(normalizeJoinCode(' 1234-5678 ')).toBe('12345678');
  });

  test('leaves a generated code untouched', () => {
    for (const code of SAMPLE) {
      expect(normalizeJoinCode(code)).toBe(code);
    }
  });
});
