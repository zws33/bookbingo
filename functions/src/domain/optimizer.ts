import { repeatValue } from './shiftedHarmonic.js';
import {
  bookCount,
  buildBudgets,
  scoreBookCounts,
  searchFreebies,
  type BookCounts,
  type ReadingBudget,
  type ScoredAssignment,
  type TagPlanner,
} from './tagPlan.js';

/**
 * One book a reading may place. Slots carry no data of their own: a budget of
 * `n` becomes `n` slots, which is the standard reduction from "this reading may
 * hold `tagBudget` tags" to the one-tag-per-slot form Kuhn's algorithm is
 * stated over. The budget is structural under it — there is no slot to exceed
 * it with.
 */
interface TagSlot {
  reading: ReadingNode;
}

interface ReadingNode extends ReadingBudget {
  claimedTags: Set<string>;
}

const maxSweeps = 64;

/**
 * Coverage first, then balance, because a tag's first book is worth more than
 * any repeat at the same budget.
 *
 * A heuristic: exact at maximum coverage, approximate on balance. The gap is
 * fractions of a point and shows up where pools are small and `tagCap` is 1;
 * `optimizerFlow.ts` is the exact planner, and `optimizer.test.ts` measures the
 * difference.
 *
 * Returns the chosen tags keyed by the reading ids `candidates` was keyed by.
 * The reading exempt from `tagCap`, if the plan uses one, is the only one
 * assigned more than `tagCap` tags.
 */
export const optimizeTagPlan: TagPlanner = (candidates, tagsCount, tagCap) =>
  searchFreebies(
    buildBudgets(candidates, tagsCount, tagCap),
    tagsCount,
    assignTags,
  ).assignments;

function assignTags(
  budgets: readonly ReadingBudget[],
  tagsCount: number,
): ScoredAssignment {
  const bookCounts: BookCounts = new Map();
  const readingNodes: ReadingNode[] = budgets.map((budget) => ({
    ...budget,
    claimedTags: new Set<string>(),
  }));

  coverAsManyTagsAsPossible(readingNodes, bookCounts);
  fillRemainingSlots(readingNodes, bookCounts);
  repairBySwapping(readingNodes, bookCounts, tagsCount);

  return {
    assignments: new Map(
      readingNodes.map((reading) => [
        reading.id,
        [...reading.claimedTags].sort(),
      ]),
    ),
    score: scoreBookCounts(bookCounts, tagsCount),
  };
}

/**
 * `bookCounts` counts one side of the claim and `reading.claimedTags` holds the
 * other, so the two must never move apart. Every placement goes through these.
 * The map holds covered tags only, so emptying a tag deletes it.
 */
function claim(
  reading: ReadingNode,
  tag: string,
  bookCounts: BookCounts,
): void {
  reading.claimedTags.add(tag);
  bookCounts.set(tag, bookCount(bookCounts, tag) + 1);
}

function release(
  reading: ReadingNode,
  tag: string,
  bookCounts: BookCounts,
): void {
  reading.claimedTags.delete(tag);
  const remaining = bookCount(bookCounts, tag) - 1;
  if (remaining > 0) {
    bookCounts.set(tag, remaining);
  } else {
    bookCounts.delete(tag);
  }
}

/**
 * Kuhn's algorithm for maximum bipartite matching, over slots on one side and
 * tags on the other, each tag matchable once.
 *
 * Matching, not a greedy: with eligibility {a} and {a, b} at a cap of 1, taking
 * `a` for the second reading strands the first at one covered tag where two
 * were reachable. One holder per tag is also what stops a reading being handed
 * a duplicate, so no check guards that.
 *
 * The matching is scaffolding for this phase alone. It lives in these locals
 * and is applied once at the end, so `bookCounts` and `claimedTags` never show
 * a half-built one — `bookCounts.size` is coverage at every point another phase
 * could read it.
 */
function coverAsManyTagsAsPossible(
  readingNodes: readonly ReadingNode[],
  bookCounts: BookCounts,
): void {
  const tagSlots: TagSlot[] = readingNodes.flatMap((reading) =>
    Array.from({ length: reading.tagBudget }, () => ({ reading })),
  );
  const slotOfTag = new Map<string, TagSlot>();
  const tagOfSlot = new Map<TagSlot, string>();

  const findAugmentingPath = (
    slot: TagSlot,
    visitedTags: Set<string>,
  ): boolean => {
    for (const tag of slot.reading.eligibleTags) {
      if (visitedTags.has(tag)) {
        continue;
      }
      visitedTags.add(tag);
      const currentHolder = slotOfTag.get(tag);
      if (
        currentHolder === undefined ||
        findAugmentingPath(currentHolder, visitedTags)
      ) {
        slotOfTag.set(tag, slot);
        tagOfSlot.set(slot, tag);
        return true;
      }
    }
    return false;
  };

  for (const slot of tagSlots) {
    if (!tagOfSlot.has(slot)) {
      findAugmentingPath(slot, new Set<string>());
    }
  }

  for (const [slot, tag] of tagOfSlot) {
    claim(slot.reading, tag, bookCounts);
  }
}

/**
 * A tag's next book is worth less the more books it already has, at every
 * coverage level, so the eligible tag with the fewest books is always the best
 * single move and this phase never computes a score. An uncovered tag holds
 * zero books, which is why coverage still outranks every repeat.
 *
 * Readings are ordered by slack — eligible tags minus budget — so a reading
 * with little room to choose claims before one with plenty takes its tag on a
 * tie. The sort is stable and `readingNodes` is in input order, so equal slack
 * keeps the caller's order.
 */
function fillRemainingSlots(
  readingNodes: readonly ReadingNode[],
  bookCounts: BookCounts,
): void {
  const mostConstrainedFirst = [...readingNodes].sort(
    (a, b) =>
      a.eligibleTags.length -
      a.tagBudget -
      (b.eligibleTags.length - b.tagBudget),
  );

  for (const reading of mostConstrainedFirst) {
    while (reading.claimedTags.size < reading.tagBudget) {
      let fewestTag: string | null = null;
      let fewestCount = 0;
      for (const tag of reading.eligibleTags) {
        if (reading.claimedTags.has(tag)) {
          continue;
        }
        const count = bookCount(bookCounts, tag);
        if (fewestTag === null || count < fewestCount) {
          fewestTag = tag;
          fewestCount = count;
        }
      }
      // `tagBudget <= eligibleTags.length` leaves this unreachable; it guards
      // the loop, it does not handle a known case.
      if (fewestTag === null) {
        break;
      }
      claim(reading, fewestTag, bookCounts);
    }
  }
}

/**
 * Needed because the matching returns *a* maximum one, and a bad one costs
 * points: with eligibility {t0,t1}, {t0,t1,t2} and {t1} at a cap of 1, giving
 * t1 to the first reading forces the third to duplicate it for depths 1/3/1
 * where 2/2/1 was reachable. Coverage is maximal either way, so only moving a
 * placed book recovers it.
 *
 * `scoreChange` prices a move at fixed coverage, which the two guards hold:
 *
 * - the tag moved from needs 2 books — moving a tag's only book drops
 *   coverage, which costs 1 point plus the fall in every repeat's value, so it
 *   can never win.
 * - the tag moved to needs 1 — moving onto an uncovered tag would raise
 *   coverage past the maximum the matching already reached, so it cannot
 *   arise. It is guarded because reaching it would price the move as a repeat
 *   rather than as a new tag.
 *
 * Coverage therefore holds for the whole sweep and is read once. `maxSweeps`
 * guards a float plateau, it is not a budget.
 *
 * Strict improvement is what leaves a gap: the optimum can sit across a run of
 * score-neutral moves that this never takes. `optimizerFlow.ts` has no such
 * stall.
 */
function repairBySwapping(
  readingNodes: readonly ReadingNode[],
  bookCounts: BookCounts,
  tagsCount: number,
): void {
  const coveredTags = bookCounts.size;

  for (let sweep = 0; sweep < maxSweeps; sweep++) {
    let improved = false;

    for (const reading of readingNodes) {
      // The snapshot stays valid: an entry is released only on its own
      // iteration, and both guards re-read live counts.
      for (const movedFrom of [...reading.claimedTags]) {
        if (bookCount(bookCounts, movedFrom) < 2) {
          continue;
        }
        for (const movedTo of reading.eligibleTags) {
          if (
            reading.claimedTags.has(movedTo) ||
            bookCount(bookCounts, movedTo) === 0
          ) {
            continue;
          }
          const scoreChange =
            repeatValue(
              tagsCount,
              coveredTags,
              bookCount(bookCounts, movedTo) + 1,
            ) -
            repeatValue(
              tagsCount,
              coveredTags,
              bookCount(bookCounts, movedFrom),
            );
          if (scoreChange > 0) {
            release(reading, movedFrom, bookCounts);
            claim(reading, movedTo, bookCounts);
            improved = true;
            break;
          }
        }
      }
    }

    if (!improved) {
      return;
    }
  }
}
