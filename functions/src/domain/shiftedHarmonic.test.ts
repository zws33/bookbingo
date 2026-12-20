import { describe, test, expect } from 'vitest';
import type { ScoringInput } from '@bookbingo/lib-types';
import { DomainError } from '../common/errors.js';
import type { ScoringEngine } from './engine.js';
import { requireParamsInBounds, shiftedHarmonic } from './shiftedHarmonic.js';
import { harmonicSum } from './statistics.js';

/**
 * The calibration cases run at N = 49 because that is the vocabulary the agreed
 * targets were derived at: a 30-tag reader's books 2-5 worth .63/.42/.32/.25.
 */
const N = 49;

/** `counts[i]` books under tag `i`, one tag per book. */
function state(counts: number[]): ScoringInput[] {
  const readings: ScoringInput[] = [];
  counts.forEach((count, tag) => {
    for (let n = 0; n < count; n++) {
      readings.push({ tags: [`t${tag}`], isFreebie: false });
    }
  });
  return readings;
}

/** `k` tags covered, one of them holding `depth` books. */
function atCoverage(k: number, depth: number): ScoringInput[] {
  return state([depth, ...Array(k - 1).fill(1)]);
}

function repeatValue(engine: ScoringEngine, k: number, j: number): number {
  return engine(atCoverage(k, j)).score - engine(atCoverage(k, j - 1)).score;
}

/**
 * The ramp written out independently of the engine, with the live constants
 * inline: a calibration case that silently followed a changed `y_min` would
 * pin nothing.
 */
function expectedY(k: number, tagsCount: number): number {
  if (tagsCount <= 1) {
    return 0.45;
  }
  return 0.45 + (0.75 - 0.45) * ((k - 1) / (tagsCount - 1));
}

const randomInt = (bound: number) => Math.floor(Math.random() * bound);

function pickDistinct(howMany: number, bound: number): Set<number> {
  const picked = new Set<number>();
  while (picked.size < howMany) picked.add(randomInt(bound));
  return picked;
}

function bump(counts: number[], tags: number[]): number[] {
  const next = [...counts];
  for (const tag of tags) next[tag] = next[tag]! + 1;
  return next;
}

describe('shiftedHarmonic', () => {
  test('scores an empty reading list as zero', () => {
    const b = shiftedHarmonic(N)([]);
    expect(b.score).toBe(0);
    expect(b.varietyPoints).toBe(0);
    expect(b.volumePoints).toBe(0);
    expect(b.totalBooks).toBe(0);
    expect(b.tagCounts.size).toBe(0);
  });

  test('counts a book that claims no tag, and scores it zero', () => {
    const b = shiftedHarmonic(N)([{ tags: [], isFreebie: false }]);
    expect(b.totalBooks).toBe(1);
    expect(b.score).toBe(0);
  });

  test('a freebie scores as the single-tag books it claims', () => {
    const engine = shiftedHarmonic(N);
    const freebie = engine([{ tags: ['t0', 't1', 't2'], isFreebie: true }]);
    expect(freebie.score).toBe(engine(state([1, 1, 1])).score);
  });

  test('counts every tag a book claims', () => {
    const b = shiftedHarmonic(N)([
      { tags: ['a', 'b'], isFreebie: false },
      { tags: ['b', 'c'], isFreebie: false },
    ]);
    expect(b.tagCounts.get('a')).toBe(1);
    expect(b.tagCounts.get('b')).toBe(2);
    expect(b.tagCounts.get('c')).toBe(1);
    expect(b.varietyPoints).toBe(3);
    expect(b.totalBooks).toBe(2);
  });

  describe('calibration', () => {
    test('rho(2) is exactly y, at every coverage', () => {
      // (y * shift) / shift with shift = 2: both steps are exact in binary.
      for (const k of [1, 2, 5, 30, N]) {
        const b = shiftedHarmonic(N)(atCoverage(k, 2));
        expect(b.volumePoints, `at k=${k}`).toBe(expectedY(k, N));
      }
    });

    test('rho(shift + 2) is half of rho(2)', () => {
      const engine = shiftedHarmonic(N);
      for (const k of [1, 5, 30, N]) {
        const y = expectedY(k, N);
        expect(
          Math.abs(repeatValue(engine, k, 4) - y / 2),
          `rho(4) at k=${k} was ${repeatValue(engine, k, 4)}, wanted ${y / 2}`,
        ).toBeLessThan(1e-12);
      }
    });

    test('the 30-tag reader hits the agreed targets', () => {
      const engine = shiftedHarmonic(N);
      const expected = [0.631, 0.421, 0.316, 0.253];
      expected.forEach((want, index) => {
        const got = repeatValue(engine, 30, index + 2);
        expect(
          Math.abs(got - want),
          `rho(${index + 2}) was ${got}, wanted ~${want}`,
        ).toBeLessThan(5e-4);
      });
    });

    test('the ratios between repeats do not move with coverage', () => {
      // rho(j) = y*a/(j-2+a), so rho(3)/rho(2) = a/(1+a) whatever y is.
      const engine = shiftedHarmonic(N);
      for (const k of [1, 5, 30, N]) {
        const ratio = repeatValue(engine, k, 3) / repeatValue(engine, k, 2);
        expect(
          Math.abs(ratio - 2 / 3),
          `at k=${k} ratio was ${ratio}`,
        ).toBeLessThan(1e-9);
      }
    });

    test('one tag of depth d sums to 2y(H(d) - 1)', () => {
      const engine = shiftedHarmonic(N);
      for (const depth of [2, 5, 31, 200]) {
        const b = engine(atCoverage(1, depth));
        const want = 2 * expectedY(1, N) * (harmonicSum(depth) - 1);
        expect(
          Math.abs(b.volumePoints - want),
          `depth ${depth} gave ${b.volumePoints}, wanted ${want}`,
        ).toBeLessThan(1e-12);
      }
    });

    test('no ceiling: volume keeps growing with depth', () => {
      // A power-law rho(j) = 1/j^p converges at p > 1 however deep the tag
      // goes. The harmonic tail is what removes that ceiling.
      const engine = shiftedHarmonic(N);
      const deep = engine(atCoverage(1, 100000)).volumePoints;
      const shallow = engine(atCoverage(1, 5000)).volumePoints;
      expect(deep, `${deep} did not exceed ${shallow}`).toBeGreaterThan(
        shallow,
      );
      expect(deep, `got ${deep}`).toBeGreaterThan(9);
    });

    test('coverage beats depth at every scale', () => {
      // Volume is logarithmic in depth, variety linear in coverage, so a
      // single tag read 1000 deep stays behind 30 tags touched once.
      const engine = shiftedHarmonic(N);
      expect(engine(atCoverage(1, 1000)).score).toBeLessThan(
        engine(atCoverage(30, 1)).score,
      );
    });
  });

  test('I1 — every book strictly increases the score', () => {
    const engine = shiftedHarmonic(25);
    let smallest = Infinity;

    for (let trial = 0; trial < 5000; trial++) {
      const counts = [
        1 + randomInt(12),
        ...Array.from({ length: 24 }, () => randomInt(13)),
      ];
      const before = engine(state(counts)).score;

      const covered = counts.flatMap((count, i) => (count > 0 ? [i] : []));
      const uncovered = counts.flatMap((count, i) => (count === 0 ? [i] : []));

      const moves: number[][] = [
        bump(counts, [covered[randomInt(covered.length)]!]),
        bump(counts, [...pickDistinct(3, 25)]),
      ];

      if (uncovered.length > 0) {
        const fresh = [...counts];
        fresh[uncovered[randomInt(uncovered.length)]!] = 1;
        moves.push(fresh);
      }

      for (const move of moves) {
        smallest = Math.min(smallest, engine(state(move)).score - before);
      }
    }

    expect(smallest, `smallest score change was ${smallest}`).toBeGreaterThan(
      0,
    );
  });

  test('I2 — repeats pay less each time, and never zero', () => {
    const engine = shiftedHarmonic(N);
    for (const k of [1, 2, 5, 30, N]) {
      let previous = Infinity;
      for (let j = 2; j <= 10; j++) {
        const value = repeatValue(engine, k, j);
        expect(value, `rho(${j}) at k=${k} was ${value}`).toBeGreaterThan(0);
        expect(value, `rho(${j}) at k=${k} did not decrease`).toBeLessThan(
          previous,
        );
        previous = value;
      }
    }
  });

  test('I3 — broader coverage decays slower', () => {
    const engine = shiftedHarmonic(N);
    for (let j = 2; j <= 6; j++) {
      for (let k = 2; k <= N; k++) {
        expect(
          repeatValue(engine, k, j),
          `rho(${j}) did not rise from k=${k - 1} to k=${k}`,
        ).toBeGreaterThan(repeatValue(engine, k - 1, j));
      }
    }
  });

  test('a one-tag vocabulary scores off y_min', () => {
    const single = shiftedHarmonic(1);
    const wide = shiftedHarmonic(N);
    const b = single(state([4]));
    expect(Number.isFinite(b.score)).toBeTruthy();
    expect(b.varietyPoints).toBe(1);
    expect(b.volumePoints).toBe(wide(atCoverage(1, 4)).volumePoints);
  });

  test('rejects parameters the invariants rule out', () => {
    for (const [yMin, yMax, shift] of [
      [0.2, 1, 2],
      [0.2, 1.4, 2],
      [0.5, 0.2, 2],
      [0, 0.5, 2],
      [-0.1, 0.5, 2],
      [0.2, 0, 2],
      [0.45, 0.75, 0],
      [0.45, 0.75, -1],
      [0.45, 0.75, NaN],
      [NaN, 0.75, 2],
    ]) {
      expect(() => requireParamsInBounds(yMin!, yMax!, shift!)).toThrow(
        expect.toSatisfy(
          (error: unknown) =>
            error instanceof DomainError && error.kind === 'corrupt',
        ),
      );
    }
  });

  test('accepts the parameter space the curve is defined on', () => {
    // shift >= 1 is a preference, not an invariant, so a fractional shift and
    // a flat ramp both have to pass.
    requireParamsInBounds(0.45, 0.75, 2);
    requireParamsInBounds(0.2, 0.9, 1);
    requireParamsInBounds(0.3, 0.3, 0.5);
  });
});
