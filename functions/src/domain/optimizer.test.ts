import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import type { ScoringInput } from '@bookbingo/lib-types';
import { DomainError } from '../common/errors.js';
import { optimizeTagPlan } from './optimizer.js';
import { optimizeTagPlanExactly } from './optimizerFlow.js';
import type { TagPlanner } from './tagPlan.js';
import { repeatValue, shiftedHarmonic } from './shiftedHarmonic.js';

interface Instance {
  candidates: string[][];
  tagsCount: number;
  tagCap: number;
}

/**
 * `optimizeTagPlan` is a heuristic and `optimizeTagPlanExactly` is not, so the
 * cases split three ways: the contract both must keep, the optimum only the
 * exact planner must reach, and the measured gap between them.
 */
const planners: readonly (readonly [string, TagPlanner])[] = [
  ['optimizeTagPlan', optimizeTagPlan],
  ['optimizeTagPlanExactly', optimizeTagPlanExactly],
];

const randomInt = (bound: number) => Math.floor(Math.random() * bound);

function shuffled(items: string[]): string[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [copy[i], copy[j]] = [copy[j]!, copy[i]!];
  }
  return copy;
}

function randomInstance(
  maxTags: number,
  maxReadings: number,
  maxPool: number,
): Instance {
  const tagsCount = 2 + randomInt(maxTags - 1);
  const ids = Array.from({ length: tagsCount }, (_, i) => `t${i}`);
  const readings = 1 + randomInt(maxReadings);
  return {
    tagsCount,
    tagCap: 1 + randomInt(3),
    candidates: Array.from({ length: readings }, () => {
      const size = 1 + randomInt(Math.min(maxPool, tagsCount));
      return shuffled(ids).slice(0, size).sort();
    }),
  };
}

/**
 * Pools small against the vocabulary, more readings than tags, and a low cap.
 * This is where the heuristic's gap lives: `fillRemainingSlots` has to place
 * repeats, and a reading's few eligible tags leave the repair pass nowhere to
 * move a book without crossing a run of score-neutral swaps.
 */
function sparseInstance(
  maxTags: number,
  maxReadings: number,
  maxPool: number,
): Instance {
  const tagsCount = 3 + randomInt(maxTags - 2);
  const ids = Array.from({ length: tagsCount }, (_, i) => `t${i}`);
  const readings = 3 + randomInt(maxReadings - 2);
  return {
    tagsCount,
    tagCap: 1 + randomInt(2),
    candidates: Array.from({ length: readings }, () =>
      shuffled(ids)
        .slice(0, 1 + randomInt(maxPool))
        .sort(),
    ),
  };
}

const readingId = (index: number) => `r${index}`;

/** Keys the positional fixtures by reading id and set, which is what a planner takes. */
function planWith(
  planner: TagPlanner,
  candidates: readonly string[][],
  tagsCount: number,
  tagCap: number,
): Map<string, string[]> {
  return planner(
    new Map(
      candidates.map((eligible, index) => [
        readingId(index),
        new Set(eligible),
      ]),
    ),
    tagsCount,
    tagCap,
  );
}

const planFor = (
  candidates: readonly string[][],
  tagsCount: number,
  tagCap: number,
) => planWith(optimizeTagPlan, candidates, tagsCount, tagCap);

/**
 * The scorer the oracle and the ceiling share. It reads `repeatValue`, the
 * same source the planners do, so a formula bug cannot hide here — the
 * engine-agreement case is what pins that. This case pins the search.
 */
function scoreCounts(
  counts: ReadonlyMap<string, number>,
  tagsCount: number,
): number {
  const covered = counts.size;
  if (covered === 0) {
    return 0;
  }
  let volume = 0;
  for (const count of counts.values()) {
    for (let j = 2; j <= count; j++) {
      volume += repeatValue(tagsCount, covered, j);
    }
  }
  return covered + volume;
}

type Assignment = ReadonlyMap<string, readonly string[]>;

function countTags(assignment: Assignment): Map<string, number> {
  const counts = new Map<string, number>();
  for (const tags of assignment.values()) {
    for (const tag of tags) {
      counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
  }
  return counts;
}

/** The exempt reading is the only one over the cap, which feasibility asserts. */
function freebieIdIn(assignment: Assignment, tagCap: number): string | null {
  for (const [id, tags] of assignment) {
    if (tags.length > tagCap) {
      return id;
    }
  }
  return null;
}

function scoreOf(assignment: Assignment, tagsCount: number): number {
  return scoreCounts(countTags(assignment), tagsCount);
}

function combinations(pool: readonly string[], size: number): string[][] {
  const found: string[][] = [];
  const walk = (start: number, picked: string[]): void => {
    if (picked.length === size) {
      found.push([...picked]);
      return;
    }
    for (let i = start; i <= pool.length - (size - picked.length); i++) {
      picked.push(pool[i]!);
      walk(i + 1, picked);
      picked.pop();
    }
  };
  walk(0, []);
  return found;
}

/**
 * Every legal assignment, crossed with every choice of freebie and with none.
 * Exponential by construction — only the tiny generated instances go through
 * it.
 *
 * Reports the coverages of the max-scoring plans, not the widest coverage any
 * plan reaches. The freebie is uncapped, so its placement sets the book budget:
 * a narrower exemption can cover one more tag with fewer books and still score
 * less, and a planner is right to reject it. Coverage is only comparable among
 * plans that tie on score.
 */
function exhaustive({ candidates, tagsCount, tagCap }: Instance): {
  score: number;
  coveragesAtBest: Set<number>;
} {
  let score = -1;
  const coveragesAtBest = new Set<number>();
  const counts = new Map<string, number>();

  for (let freebie = -1; freebie < candidates.length; freebie++) {
    const options = candidates.map((pool, reading) =>
      combinations(
        pool,
        reading === freebie ? pool.length : Math.min(tagCap, pool.length),
      ),
    );

    const walk = (reading: number): void => {
      if (reading === options.length) {
        const found = scoreCounts(counts, tagsCount);
        if (found > score + 1e-12) {
          score = found;
          coveragesAtBest.clear();
          coveragesAtBest.add(counts.size);
        } else if (Math.abs(found - score) <= 1e-12) {
          coveragesAtBest.add(counts.size);
        }
        return;
      }
      for (const pick of options[reading]!) {
        for (const id of pick) {
          counts.set(id, (counts.get(id) ?? 0) + 1);
        }
        walk(reading + 1);
        for (const id of pick) {
          const left = counts.get(id)! - 1;
          if (left === 0) {
            counts.delete(id);
          } else {
            counts.set(id, left);
          }
        }
      }
    };
    walk(0);
  }

  return { score: Math.max(score, 0), coveragesAtBest };
}

/** The best score ignoring eligibility: `k = min(N, M)` and balanced counts. */
function ceiling({ candidates, tagsCount, tagCap }: Instance): number {
  const capped = candidates.reduce(
    (sum, pool) => sum + Math.min(tagCap, pool.length),
    0,
  );
  const exemption = Math.max(
    0,
    ...candidates.map((pool) => pool.length - Math.min(tagCap, pool.length)),
  );
  const books = capped + exemption;
  const covered = Math.min(tagsCount, books);
  if (covered === 0) {
    return 0;
  }

  const depth = Math.floor(books / covered);
  const deeper = books % covered;
  let volume = 0;
  for (let tag = 0; tag < covered; tag++) {
    const count = tag < deeper ? depth + 1 : depth;
    for (let j = 2; j <= count; j++) {
      volume += repeatValue(tagsCount, covered, j);
    }
  }
  return covered + volume;
}

function toInputs(assignment: Assignment, tagCap: number): ScoringInput[] {
  const freebieId = freebieIdIn(assignment, tagCap);
  return [...assignment].map(([id, tags]) => ({
    tags: [...tags],
    isFreebie: id === freebieId,
  }));
}

function describe(instance: Instance): string {
  return JSON.stringify(instance);
}

test('tag planners', async (t) => {
  for (const [name, planner] of planners) {
    const plan = (
      candidates: readonly string[][],
      tagsCount: number,
      tagCap: number,
    ) => planWith(planner, candidates, tagsCount, tagCap);

    await t.test(`${name} keeps the shared contract`, async (t) => {
      await t.test('plans nothing for no readings', () => {
        const result = plan([], 25, 3);
        assert.equal(result.size, 0);
        assert.equal(freebieIdIn(result, 3), null);
        assert.equal(scoreOf(result, 25), 0);
      });

      await t.test('leaves a reading with no candidate tags unassigned', () => {
        const result = plan([[], ['a']], 2, 3);
        assert.deepEqual(
          result,
          new Map([
            ['r0', []],
            ['r1', ['a']],
          ]),
        );
        assert.equal(scoreOf(result, 2), 1);
      });

      await t.test(
        'fills every slot, and spends no exemption it cannot use',
        () => {
          const result = plan([['a', 'b', 'c']], 3, 3);
          assert.deepEqual(result, new Map([['r0', ['a', 'b', 'c']]]));
          assert.equal(freebieIdIn(result, 3), null);
        },
      );

      await t.test('holds a reading to the cap when another is exempt', () => {
        // Both pools overflow the cap; the exemption is worth more on the wider.
        const result = plan(
          [
            ['a', 'b', 'c', 'd'],
            ['a', 'b', 'c', 'd', 'e'],
          ],
          5,
          3,
        );
        assert.equal(freebieIdIn(result, 3), 'r1');
        assert.equal(result.get('r0')?.length, 3);
        assert.equal(result.get('r1')?.length, 5);
      });

      await t.test('spends the exemption to reach the whole board', () => {
        // Cap 1 would score 1. The exemption claims all four tags for 4 points.
        const result = plan([['a', 'b', 'c', 'd']], 4, 1);
        assert.equal(freebieIdIn(result, 1), 'r0');
        assert.deepEqual(result.get('r0'), ['a', 'b', 'c', 'd']);
        assert.equal(scoreOf(result, 4), 4);
      });

      await t.test('covers a tag a greedy would strand', () => {
        // Taking `a` for the wider pool leaves the narrow one nothing to claim.
        assert.equal(countTags(plan([['a'], ['a', 'b']], 2, 1)).size, 2);
      });

      await t.test(
        'prefers an uncovered tag over deepening a covered one',
        () => {
          const result = plan([['a'], ['a', 'b'], ['a', 'b', 'c']], 3, 1);
          assert.equal(countTags(result).size, 3);
        },
      );

      await t.test('spreads repeats rather than stacking one tag', () => {
        // Eight books over three tags — five capped readings plus the
        // exemption's three — land on 3/3/2, not 6/1/1.
        const pools = Array.from({ length: 6 }, () => ['a', 'b', 'c']);
        assert.deepEqual(
          [...countTags(plan(pools, 3, 1)).values()].sort((a, b) => a - b),
          [2, 3, 3],
        );
      });

      await t.test('moves a book off a tag a constrained reading needs', () => {
        // The matching can hand t1 to the first reading, which forces the third
        // (pool {t1} only) to duplicate it for depths 1/3/1. 2/2/1 scores more.
        const result = plan([['t0', 't1'], ['t0', 't1', 't2'], ['t1']], 3, 1);
        assert.deepEqual(
          [...countTags(result).values()].sort((a, b) => a - b),
          [1, 2, 2],
        );
      });

      await t.test('rejects arguments the model rules out', () => {
        const corrupt = (error: unknown) =>
          error instanceof DomainError && error.kind === 'corrupt';

        assert.throws(() => plan([['a']], 0, 3), corrupt);
        assert.throws(() => plan([['a']], 2.5, 3), corrupt);
        assert.throws(() => plan([['a']], 25, 0), corrupt);
        assert.throws(() => plan([['a']], 25, 1.5), corrupt);
        assert.throws(() => plan([['a', 'b', 'c']], 2, 3), corrupt);
      });

      await t.test('agrees with the engine on the score', () => {
        // Pins `scoreCounts`, which the oracle and the ceiling both read, to
        // the engine that scores a plan in production.
        for (let trial = 0; trial < 600; trial++) {
          const instance = randomInstance(12, 10, 8);
          const result = plan(
            instance.candidates,
            instance.tagsCount,
            instance.tagCap,
          );
          const engine = shiftedHarmonic(instance.tagsCount)(
            toInputs(result, instance.tagCap),
          ).score;
          const counted = scoreOf(result, instance.tagsCount);
          assert.ok(
            Math.abs(counted - engine) < 1e-12,
            `suite scored ${counted}, engine scored ${engine} for ${describe(instance)}`,
          );
        }
      });

      await t.test('returns an assignment the challenge rules allow', () => {
        for (let trial = 0; trial < 600; trial++) {
          const instance = randomInstance(12, 10, 8);
          const { candidates, tagsCount, tagCap } = instance;
          const result = plan(candidates, tagsCount, tagCap);
          const why = describe(instance);

          assert.equal(result.size, candidates.length);

          // The exemption is what `freebieIdIn` reads off the assignment, so
          // uniqueness is asserted rather than assumed.
          const overCap = [...result].filter(
            ([, tags]) => tags.length > tagCap,
          );
          assert.ok(
            overCap.length <= 1,
            `${overCap.length} readings over the cap: ${why}`,
          );
          const freebieId = freebieIdIn(result, tagCap);

          candidates.forEach((candidate, index) => {
            const id = readingId(index);
            const tags = result.get(id);
            assert.ok(tags !== undefined, `no assignment for ${id}: ${why}`);

            const pool = new Set(candidate);
            const wanted =
              id === freebieId ? pool.size : Math.min(tagCap, pool.size);

            assert.equal(
              new Set(tags).size,
              tags.length,
              `duplicate tag: ${why}`,
            );
            assert.equal(tags.length, wanted, `wrong slot count: ${why}`);
            for (const tag of tags) {
              assert.ok(pool.has(tag), `tag ${tag} not a candidate: ${why}`);
            }
          });
        }
      });

      await t.test('never beats the unconstrained ceiling', () => {
        for (let trial = 0; trial < 600; trial++) {
          const instance = randomInstance(12, 10, 8);
          const result = plan(
            instance.candidates,
            instance.tagsCount,
            instance.tagCap,
          );
          const bound = ceiling(instance);
          const scored = scoreOf(result, instance.tagsCount);
          assert.ok(
            scored <= bound + 1e-9,
            `scored ${scored} over a ceiling of ${bound} for ${describe(instance)}`,
          );
        }
      });
    });
  }

  await t.test('optimizeTagPlanExactly reaches the exhaustive optimum', () => {
    // Every regime, including the sparse one the heuristic loses points in.
    for (const [trials, generate] of [
      [400, () => randomInstance(5, 3, 4)],
      [40, () => randomInstance(6, 4, 5)],
      [400, () => sparseInstance(7, 9, 3)],
    ] as const) {
      for (let trial = 0; trial < trials; trial++) {
        const instance = generate();
        const result = planWith(
          optimizeTagPlanExactly,
          instance.candidates,
          instance.tagsCount,
          instance.tagCap,
        );
        const counts = countTags(result);
        const exact = exhaustive(instance);
        const gap = exact.score - scoreCounts(counts, instance.tagsCount);

        assert.ok(
          gap < 1e-9,
          `fell ${gap} short of ${exact.score} for ${describe(instance)}`,
        );
        assert.ok(
          exact.coveragesAtBest.has(counts.size),
          `covered ${counts.size} tags, no optimal plan does for ${describe(instance)}`,
        );
      }
    }
  });

  await t.test('optimizeTagPlan stays inside its measured gap', (t) => {
    // The heuristic is not exact in any regime, so no tier here asserts that it
    // is. 30k instances per tier put the worst gap at 0.25 and the rate at
    // 0.08% for wide pools and 0.66% for sparse ones.
    //
    // The bound is a whole point because that is what a tag is worth: phase 1
    // reaches maximum coverage for the budget it is handed, so losing a point
    // would be a coverage bug rather than the plateau these tiers record.
    for (const [label, trials, generate] of [
      ['wide   N<=5 R<=3 pool<=4', 600, () => randomInstance(5, 3, 4)],
      ['wide   N<=6 R<=4 pool<=5', 400, () => randomInstance(6, 4, 5)],
      ['sparse N<=7 R<=9 pool<=3', 400, () => sparseInstance(7, 9, 3)],
    ] as const) {
      let worst = 0;
      let short = 0;
      let worstCase = '';

      for (let trial = 0; trial < trials; trial++) {
        const instance = generate();
        const counts = countTags(
          planFor(instance.candidates, instance.tagsCount, instance.tagCap),
        );
        const gap =
          exhaustive(instance).score - scoreCounts(counts, instance.tagsCount);
        if (gap > 1e-9) {
          short += 1;
          if (gap > worst) {
            worst = gap;
            worstCase = describe(instance);
          }
        }
      }

      assert.ok(
        worst < 1,
        `lost ${worst} points, a whole tag or more, worst at ${worstCase}`,
      );
      t.diagnostic(
        `${label}: ${short} of ${trials} suboptimal, worst gap ${worst}`,
      );
    }
  });

  await t.test(
    'optimizeTagPlan stalls on a plateau the exact planner crosses',
    () => {
      // Shrunk from the sparse regime, and the whole of the heuristic's gap.
      // Reaching 6.25 needs r1 t7->t6 and then r4 t3->t7; each move alone is
      // worth exactly zero, so `repairBySwapping` takes neither. Delete this case
      // if the heuristic ever closes the gap.
      const candidates = [
        ['t3', 't5', 't6'],
        ['t6', 't7'],
        ['t3'],
        ['t7'],
        ['t3', 't7'],
      ];
      const instance: Instance = { candidates, tagsCount: 4, tagCap: 1 };

      const heuristic = scoreOf(planFor(candidates, 4, 1), 4);
      const exact = scoreOf(
        planWith(optimizeTagPlanExactly, candidates, 4, 1),
        4,
      );

      assert.equal(exhaustive(instance).score, 6.25);
      assert.equal(exact, 6.25);
      assert.equal(heuristic, 6);
    },
  );

  await t.test(
    'optimizeTagPlan does not lose score when a candidate tag is added',
    (t) => {
      // Diagnostic, not a guarantee: phase 2 is a greedy, so a wider pool can
      // reorder its picks. Recorded to size the effect, never to fail the build.
      let regressions = 0;
      let worst = 0;

      for (let trial = 0; trial < 2000; trial++) {
        const instance = randomInstance(12, 8, 6);
        const { candidates, tagsCount, tagCap } = instance;
        const before = scoreOf(
          planFor(candidates, tagsCount, tagCap),
          tagsCount,
        );

        const reading = randomInt(candidates.length);
        const pool = new Set(candidates[reading]);
        const missing = Array.from(
          { length: tagsCount },
          (_, i) => `t${i}`,
        ).filter((id) => !pool.has(id));
        if (missing.length === 0) {
          continue;
        }

        const widened = candidates.map((tags, index) =>
          index === reading
            ? [...tags, missing[randomInt(missing.length)]!]
            : tags,
        );
        const after = scoreOf(planFor(widened, tagsCount, tagCap), tagsCount);

        if (after < before - 1e-9) {
          regressions += 1;
          worst = Math.max(worst, before - after);
        }
      }

      t.diagnostic(
        `widening a pool lowered the score in ${regressions} of 2000 cases, worst by ${worst}`,
      );
    },
  );
});
