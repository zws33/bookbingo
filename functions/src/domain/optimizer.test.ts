import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import type { ScoringInput } from '@bookbingo/lib-types';
import { DomainError } from '../common/errors.js';
import { optimizeTagPlan } from './optimizer.js';
import { repeatValue, shiftedHarmonic } from './shiftedHarmonic.js';

interface Instance {
  candidates: string[][];
  tagsCount: number;
  tagCap: number;
}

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

const readingId = (index: number) => `r${index}`;

/** Keys the positional fixtures by reading id and set, which is what the planner takes. */
function planFor(
  candidates: readonly string[][],
  tagsCount: number,
  tagCap: number,
): Map<string, string[]> {
  return optimizeTagPlan(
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

/**
 * The scorer the oracle and the ceiling share. It reads `repeatValue`, the
 * same source the optimizer does, so a formula bug cannot hide here — the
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
 */
function exhaustive({ candidates, tagsCount, tagCap }: Instance): {
  score: number;
  coverage: number;
} {
  let score = 0;
  let coverage = 0;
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
        score = Math.max(score, scoreCounts(counts, tagsCount));
        coverage = Math.max(coverage, counts.size);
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

  return { score, coverage };
}

/** The best score ignoring eligibility: `k = min(N, M)` and balanced depths. */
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

test('optimizeTagPlan', async (t) => {
  await t.test('plans nothing for no readings', () => {
    const plan = planFor([], 25, 3);
    assert.equal(plan.size, 0);
    assert.equal(freebieIdIn(plan, 3), null);
    assert.equal(scoreOf(plan, 25), 0);
  });

  await t.test('leaves a reading with no candidate tags unassigned', () => {
    const plan = planFor([[], ['a']], 2, 3);
    assert.deepEqual(
      plan,
      new Map([
        ['r0', []],
        ['r1', ['a']],
      ]),
    );
    assert.equal(scoreOf(plan, 2), 1);
  });

  await t.test(
    'fills every slot, and spends no exemption it cannot use',
    () => {
      const plan = planFor([['a', 'b', 'c']], 3, 3);
      assert.deepEqual(plan, new Map([['r0', ['a', 'b', 'c']]]));
      assert.equal(freebieIdIn(plan, 3), null);
    },
  );

  await t.test('holds a reading to the cap when another is exempt', () => {
    // Both pools overflow the cap; the exemption is worth more on the wider.
    const plan = planFor(
      [
        ['a', 'b', 'c', 'd'],
        ['a', 'b', 'c', 'd', 'e'],
      ],
      5,
      3,
    );
    assert.equal(freebieIdIn(plan, 3), 'r1');
    assert.equal(plan.get('r0')?.length, 3);
    assert.equal(plan.get('r1')?.length, 5);
  });

  await t.test('spends the exemption to reach the whole board', () => {
    // Cap 1 would score 1. The exemption claims all four tags for 4 points.
    const plan = planFor([['a', 'b', 'c', 'd']], 4, 1);
    assert.equal(freebieIdIn(plan, 1), 'r0');
    assert.deepEqual(plan.get('r0'), ['a', 'b', 'c', 'd']);
    assert.equal(scoreOf(plan, 4), 4);
  });

  await t.test('covers a tag a greedy would strand', () => {
    // Taking `a` for the wider pool leaves the narrow one nothing to claim.
    const plan = planFor([['a'], ['a', 'b']], 2, 1);
    assert.equal(countTags(plan).size, 2);
  });

  await t.test('prefers an uncovered tag over deepening a covered one', () => {
    const plan = planFor([['a'], ['a', 'b'], ['a', 'b', 'c']], 3, 1);
    assert.equal(countTags(plan).size, 3);
  });

  await t.test('spreads repeats rather than stacking one tag', () => {
    // Eight books over three tags — five capped readings plus the exemption's
    // three — land on 3/3/2, not 6/1/1.
    const pools = Array.from({ length: 6 }, () => ['a', 'b', 'c']);
    const plan = planFor(pools, 3, 1);
    assert.deepEqual(
      [...countTags(plan).values()].sort((a, b) => a - b),
      [2, 3, 3],
    );
  });

  await t.test('moves a book off a tag a constrained reading needs', () => {
    // The matching can hand t1 to the first reading, which forces the third
    // (pool {t1} only) to duplicate it for depths 1/3/1. 2/2/1 scores more.
    const plan = planFor([['t0', 't1'], ['t0', 't1', 't2'], ['t1']], 3, 1);
    assert.deepEqual(
      [...countTags(plan).values()].sort((a, b) => a - b),
      [1, 2, 2],
    );
  });

  await t.test('rejects arguments the model rules out', () => {
    const corrupt = (error: unknown) =>
      error instanceof DomainError && error.kind === 'corrupt';

    assert.throws(() => planFor([['a']], 0, 3), corrupt);
    assert.throws(() => planFor([['a']], 2.5, 3), corrupt);
    assert.throws(() => planFor([['a']], 25, 0), corrupt);
    assert.throws(() => planFor([['a']], 25, 1.5), corrupt);
    assert.throws(() => planFor([['a', 'b', 'c']], 2, 3), corrupt);
  });

  await t.test("the suite's scorer agrees with the engine", () => {
    // Pins `scoreCounts`, which the oracle and the ceiling both read, to the
    // engine that scores a plan in production.
    for (let trial = 0; trial < 3000; trial++) {
      const instance = randomInstance(12, 10, 8);
      const plan = planFor(
        instance.candidates,
        instance.tagsCount,
        instance.tagCap,
      );
      const engine = shiftedHarmonic(instance.tagsCount)(
        toInputs(plan, instance.tagCap),
      ).score;
      const counted = scoreOf(plan, instance.tagsCount);
      assert.ok(
        Math.abs(counted - engine) < 1e-12,
        `suite scored ${counted}, engine scored ${engine} for ${describe(instance)}`,
      );
    }
  });

  await t.test('returns an assignment the challenge rules allow', () => {
    for (let trial = 0; trial < 3000; trial++) {
      const instance = randomInstance(12, 10, 8);
      const { candidates, tagsCount, tagCap } = instance;
      const plan = planFor(candidates, tagsCount, tagCap);
      const why = describe(instance);

      assert.equal(plan.size, candidates.length);

      // The exemption is what `freebieIdIn` reads off the assignment, so
      // uniqueness is asserted rather than assumed.
      const overCap = [...plan].filter(([, tags]) => tags.length > tagCap);
      assert.ok(
        overCap.length <= 1,
        `${overCap.length} readings over the cap: ${why}`,
      );
      const freebieId = freebieIdIn(plan, tagCap);

      candidates.forEach((candidate, index) => {
        const id = readingId(index);
        const tags = plan.get(id);
        assert.ok(tags !== undefined, `no assignment for ${id}: ${why}`);

        const pool = new Set(candidate);
        const wanted =
          id === freebieId ? pool.size : Math.min(tagCap, pool.size);

        assert.equal(new Set(tags).size, tags.length, `duplicate tag: ${why}`);
        assert.equal(tags.length, wanted, `wrong slot count: ${why}`);
        for (const tag of tags) {
          assert.ok(pool.has(tag), `tag ${tag} not a candidate: ${why}`);
        }
      });
    }
  });

  await t.test('never beats the unconstrained ceiling', () => {
    for (let trial = 0; trial < 3000; trial++) {
      const instance = randomInstance(12, 10, 8);
      const plan = planFor(
        instance.candidates,
        instance.tagsCount,
        instance.tagCap,
      );
      const bound = ceiling(instance);
      const scored = scoreOf(plan, instance.tagsCount);
      assert.ok(
        scored <= bound + 1e-9,
        `scored ${scored} over a ceiling of ${bound} for ${describe(instance)}`,
      );
    }
  });

  await t.test('matches the exhaustive optimum', async (t) => {
    // Two tiers: many narrow instances for breadth, fewer wide ones for depth.
    // Both are sized so the exponential oracle stays inside the suite budget.
    for (const [trials, maxTags, maxReadings, maxPool] of [
      [1500, 5, 3, 4],
      [60, 6, 4, 5],
    ]) {
      let worst = 0;
      let worstCase = '';

      for (let trial = 0; trial < trials!; trial++) {
        const instance = randomInstance(maxTags!, maxReadings!, maxPool!);
        const plan = planFor(
          instance.candidates,
          instance.tagsCount,
          instance.tagCap,
        );
        const exact = exhaustive(instance);
        const counts = countTags(plan);

        assert.equal(
          counts.size,
          exact.coverage,
          `covered ${counts.size} tags where ${exact.coverage} was reachable for ${describe(instance)}`,
        );

        const gap = exact.score - scoreCounts(counts, instance.tagsCount);
        if (gap > worst) {
          worst = gap;
          worstCase = describe(instance);
        }
      }

      assert.ok(
        worst < 1e-9,
        `fell ${worst} short of the optimum, worst at ${worstCase}`,
      );
      t.diagnostic(
        `N<=${maxTags} R<=${maxReadings} pool<=${maxPool}: ${trials} instances, worst gap ${worst}`,
      );
    }
  });

  await t.test('does not lose score when a candidate tag is added', (t) => {
    // Diagnostic, not a guarantee: phase 2 is a greedy, so a wider pool can
    // reorder its picks. Recorded to size the effect, never to fail the build.
    let regressions = 0;
    let worst = 0;

    for (let trial = 0; trial < 2000; trial++) {
      const instance = randomInstance(12, 8, 6);
      const { candidates, tagsCount, tagCap } = instance;
      const before = scoreOf(planFor(candidates, tagsCount, tagCap), tagsCount);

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
  });
});
