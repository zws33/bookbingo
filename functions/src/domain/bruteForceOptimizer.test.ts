import type { ScoringInput } from '@bookbingo/lib-types';
import { shiftedHarmonic } from './shiftedHarmonic.js';

export function generateCollection(
  tagsCount: number,
  readingsCount: number,
  freebieTags: number,
): ScoringInput[] {
  const tagIds = Array.from({ length: tagsCount }, (_, i) => `t${i}`);
  const readings: ScoringInput[] = [
    { tags: sample(tagIds, freebieTags), isFreebie: true },
  ];
  for (let i = 1; i < readingsCount; i++) {
    readings.push({ tags: sample(tagIds, 3), isFreebie: false });
  }
  return readings;
}

/** Candidate tag lists for the optimizer: 1 to 8 possible tags per reading. */
export function generateCandidates(
  tagsCount: number,
  readingsCount: number,
): string[][] {
  const tagIds = Array.from({ length: tagsCount }, (_, i) => `t${i}`);
  const maxTags = Math.min(8, tagsCount);
  return Array.from({ length: readingsCount }, () =>
    sample(tagIds, 1 + Math.floor(Math.random() * maxTags)),
  );
}

/**
 * Milliseconds for one scoring call on one valid assignment. Multiply by
 * `countConfigurations` for the cost of a brute-force run.
 *
 * The scores are summed and returned so the loop cannot be optimized away.
 */
export function measureScoringTime(
  tagsCount: number,
  readingsCount: number,
  freebieTags: number,
  iterations = 100_000,
): { msPerCall: number; checksum: number } {
  const readings = generateCollection(tagsCount, readingsCount, freebieTags);
  const engine = shiftedHarmonic(tagsCount);

  let checksum = 0;
  const start = performance.now();
  for (let i = 0; i < iterations; i++) {
    checksum += engine(readings).score;
  }
  const elapsed = performance.now() - start;

  return { msPerCall: elapsed / iterations, checksum };
}

/**
 * Selections a brute force would enumerate: every reading takes `tagCap` of
 * its possibles except the one freebie, which takes all of them.
 *
 * A reading holding at most `tagCap` possibles weighs 1, because keeping all
 * of its tags and capping it produce the same list — so every such reading as
 * freebie enumerates the same set, and they collapse to a single term.
 *
 * Exact only while the result stays under 2^53; past that it is an order of
 * magnitude, which is all an infeasible count needs to be.
 */
export function countConfigurations(
  candidates: string[][],
  tagCap: number,
): number {
  const weights = candidates.map((tags) =>
    tags.length > tagCap ? choose(tags.length, tagCap) : 1,
  );
  const product = weights.reduce((total, weight) => total * weight, 1);

  return weights.reduce(
    (total, weight) => (weight === 1 ? total : total + product / weight),
    weights.includes(1) ? product : 0,
  );
}

function choose(n: number, k: number): number {
  let result = 1;
  for (let i = 1; i <= k; i++) {
    result = (result * (n - k + i)) / i;
  }
  return result;
}

function sample(tagIds: string[], count: number): string[] {
  const pool = [...tagIds];
  const picked: string[] = [];
  for (let i = 0; i < count; i++) {
    picked.push(...pool.splice(Math.floor(Math.random() * pool.length), 1));
  }
  return picked;
}
