import { test, describe, expect } from 'vitest';
import { Engines, parseEngine, scoringEngine } from './scoringEngines.js';

describe('parseEngine', () => {
  test('accepts every registered name', () => {
    for (const engine of Engines) {
      expect(parseEngine(engine)).toBe(engine);
    }
  });

  test('rejects anything else', () => {
    for (const value of [
      'shifted-harmonic',
      'SHIFTED HARMONIC',
      '',
      ' SHIFTED_HARMONIC',
      undefined,
      null,
      0,
      {},
    ]) {
      expect(parseEngine(value)).toBeUndefined();
    }
  });
});

describe('scoringEngine', () => {
  test('builds every registered engine', () => {
    for (const engine of Engines) {
      expect(typeof scoringEngine(25, engine)).toBe('function');
    }
  });
});
