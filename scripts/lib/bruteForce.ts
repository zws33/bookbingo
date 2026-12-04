import type { ScoringInput } from '@bookbingo/lib-types';
import { shiftedHarmonic } from '../../functions/src/domain/shiftedHarmonic.js';

export interface Instance {
  tagsCount: number;
  readingsCount: number;
  tagCap: number;
  freebiePool: number;
}

export interface Timing {
  usPerCall: number;
  checksum: number;
}

/** Distinct assignments the timed loop rotates through. */
const POOL = 512;

/**
 * Selections a brute force would enumerate: every reading takes `tagCap` of
 * its candidates except the one freebie, which takes all of them.
 *
 * A reading holding at most `tagCap` candidates weighs 1, because keeping all
 * of its tags and capping it produce the same list — so every such reading as
 * freebie enumerates the same set, and they collapse to a single term.
 *
 * Exact only while the result stays under 2^53; past that it is an order of
 * magnitude, which is all an infeasible count needs to be.
 */
export function countConfigurations(
  poolWidths: readonly number[],
  tagCap: number,
): number {
  const weights = poolWidths.map((width) =>
    width > tagCap ? choose(width, tagCap) : 1,
  );
  const product = weights.reduce((total, weight) => total * weight, 1);

  return weights.reduce(
    (total, weight) => (weight === 1 ? total : total + product / weight),
    weights.includes(1) ? product : 0,
  );
}

export function choose(n: number, k: number): number {
  if (k < 0 || k > n) {
    return 0;
  }
  let result = 1;
  for (let i = 1; i <= k; i++) {
    result = (result * (n - k + i)) / i;
  }
  return result;
}

/**
 * Microseconds for one scoring call, averaged over `POOL` random assignments.
 * Multiply by `countConfigurations` for the cost of a brute-force run at the
 * same reading count — the cost per call is linear in it.
 *
 * Timing brackets the whole loop rather than each call: per-call brackets put
 * V8's warmup tiers and GC pauses in the mean, which measures ~2x the steady
 * state. The warmup pass exists for the same reason, and the pool keeps the
 * engine off one collection's Map shape.
 *
 * The scores are summed and returned so the loop cannot be optimized away.
 */
export function measureScoringTime(
  instance: Instance,
  rounds: number,
  random: () => number,
): Timing {
  const engine = shiftedHarmonic(instance.tagsCount);
  const pool = Array.from({ length: POOL }, () =>
    generateCollection(instance, random),
  );

  let checksum = 0;
  for (let round = 0; round < Math.ceil(rounds / 2); round++) {
    for (const readings of pool) {
      checksum += engine(readings).score;
    }
  }

  const start = performance.now();
  for (let round = 0; round < rounds; round++) {
    for (const readings of pool) {
      checksum += engine(readings).score;
    }
  }
  const elapsed = performance.now() - start;

  return { usPerCall: (elapsed / (rounds * POOL)) * 1000, checksum };
}

export function generateCollection(
  instance: Instance,
  random: () => number,
): ScoringInput[] {
  const tagIds = Array.from({ length: instance.tagsCount }, (_, i) => `t${i}`);
  const readings: ScoringInput[] = [
    { tags: sample(tagIds, instance.freebiePool, random), isFreebie: true },
  ];
  for (let i = 1; i < instance.readingsCount; i++) {
    readings.push({
      tags: sample(tagIds, instance.tagCap, random),
      isFreebie: false,
    });
  }
  return readings;
}

export function sample(
  tagIds: readonly string[],
  count: number,
  random: () => number,
): string[] {
  const pool = [...tagIds];
  const picked: string[] = [];
  for (let i = 0; i < Math.min(count, pool.length); i++) {
    picked.push(...pool.splice(Math.floor(random() * pool.length), 1));
  }
  return picked;
}

/** mulberry32, so a run is reproducible from its `--seed`. */
export function createRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SECONDS_PER_YEAR = 3.15576e7;

export function formatDuration(seconds: number): string {
  if (seconds < 1) {
    return `${(seconds * 1000).toFixed(0)} ms`;
  }
  if (seconds < 60) {
    return `${seconds.toFixed(2)} s`;
  }
  if (seconds < 3600) {
    return `${(seconds / 60).toFixed(1)} min`;
  }
  if (seconds < 86_400) {
    return `${(seconds / 3600).toFixed(1)} hr`;
  }
  if (seconds < SECONDS_PER_YEAR) {
    return `${(seconds / 86_400).toFixed(1)} days`;
  }
  const years = seconds / SECONDS_PER_YEAR;
  return years < 1e6
    ? `${years.toFixed(0)} yr`
    : `${years.toExponential(2)} yr`;
}
