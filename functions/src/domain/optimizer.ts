import { DomainError } from '../common/errors.js';
import { repeatValue } from './shiftedHarmonic.js';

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

/** The immutable input to one solve; `ReadingNode` is its mutable form. */
interface ReadingBudget {
  id: string;
  eligibleTags: readonly string[];
  tagBudget: number;
}

interface ReadingNode extends ReadingBudget {
  claimedTags: Set<string>;
}

/**
 * Books per tag, holding covered tags only, so `size` is the coverage the score
 * ramps on. One instance per solve: `searchFreebies` compares whole solves, and
 * each has to start from zero.
 */
type BookCounts = Map<string, number>;

interface ScoredAssignment {
  assignments: Map<string, string[]>;
  score: number;
}

const maxSweeps = 64;

/**
 * Coverage first, then balance, because a tag's first book is worth more
 * than any repeat anywhere.
 *
 * Returns the chosen tags keyed by the reading ids `candidates` was keyed by.
 * The reading exempt from `tagCap`, if the plan uses one, is the only one
 * assigned more than `tagCap` tags.
 */
export function optimizeTagPlan(
  candidates: ReadonlyMap<string, ReadonlySet<string>>,
  tagsCount: number,
  tagCap: number,
): Map<string, string[]> {
  requireArgsInBounds(tagsCount, tagCap);

  // Sorted, not merely collected: `fillRemainingSlots` breaks a count tie by
  // taking the first tag it meets, so without this the plan would turn on the
  // caller's insertion order.
  const budgets: ReadingBudget[] = [...candidates].map(([id, eligible]) => {
    const eligibleTags = [...eligible].sort();
    return {
      id,
      eligibleTags,
      tagBudget: Math.min(tagCap, eligibleTags.length),
    };
  });

  const distinctTags = new Set(
    budgets.flatMap(({ eligibleTags }) => eligibleTags),
  ).size;
  if (distinctTags > tagsCount) {
    throw new DomainError(
      'corrupt',
      `Candidate tags outside the vocabulary: ${distinctTags} distinct tags for a vocabulary of ${tagsCount}.`,
    );
  }

  return searchFreebies(budgets, tagsCount).assignments;
}

/**
 * One reading may be exempted from the cap, so the search solves once with no
 * exemption and once per reading that could use one.
 *
 * The bound rises with the budget it is given — an extra book either covers a
 * new tag, which also raises what every repeat is worth, or deepens one — so
 * taking candidates in descending `extraBudget` order lets the first one the
 * bound fails to beat end the loop. The bound must ignore eligibility: pruning
 * against an earlier assignment would prune against a heuristic value, which
 * can discard the better exemption.
 */
function searchFreebies(
  budgets: readonly ReadingBudget[],
  tagsCount: number,
): ScoredAssignment {
  const totalTagBudget = budgets.reduce(
    (sum, budget) => sum + budget.tagBudget,
    0,
  );

  let best = assignTags(budgets, tagsCount);

  const freebieCandidates = budgets
    .map(({ id, eligibleTags, tagBudget }) => ({
      id,
      extraBudget: eligibleTags.length - tagBudget,
    }))
    .filter((reading) => reading.extraBudget > 0)
    .sort((a, b) => b.extraBudget - a.extraBudget);

  for (const { id, extraBudget } of freebieCandidates) {
    if (
      best.score >= scoreUpperBound(totalTagBudget + extraBudget, tagsCount)
    ) {
      break;
    }
    const exemptedBudgets = budgets.map((budget) =>
      budget.id === id
        ? { ...budget, tagBudget: budget.eligibleTags.length }
        : budget,
    );
    const candidate = assignTags(exemptedBudgets, tagsCount);
    if (candidate.score > best.score) {
      best = candidate;
    }
  }

  return best;
}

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
    score: score(bookCounts, tagsCount),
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

function bookCount(bookCounts: BookCounts, tag: string): number {
  return bookCounts.get(tag) ?? 0;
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
 * t1 to the first reading forces the third to duplicate it for counts 1/3/1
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

/** Drives the exemption comparison only; the engine scores the plan a caller keeps. */
function score(bookCounts: BookCounts, tagsCount: number): number {
  const coveredTags = bookCounts.size;
  if (coveredTags === 0) {
    return 0;
  }

  let volumePoints = 0;
  for (const count of bookCounts.values()) {
    for (let j = 2; j <= count; j++) {
      volumePoints += repeatValue(tagsCount, coveredTags, j);
    }
  }
  return coveredTags + volumePoints;
}

/**
 * The best `totalTagBudget` books could reach with eligibility ignored:
 * coverage as wide as they allow, then counts within one of each other. A
 * budget of 7 over 3 tags is 3/2/2.
 */
function scoreUpperBound(totalTagBudget: number, tagsCount: number): number {
  const coveredTags = Math.min(tagsCount, totalTagBudget);
  if (coveredTags === 0) {
    return 0;
  }

  const baseDepth = Math.floor(totalTagBudget / coveredTags);
  const deeperTagCount = totalTagBudget % coveredTags;
  let volumePoints = 0;
  for (let position = 0; position < coveredTags; position++) {
    const count = position < deeperTagCount ? baseDepth + 1 : baseDepth;
    for (let j = 2; j <= count; j++) {
      volumePoints += repeatValue(tagsCount, coveredTags, j);
    }
  }
  return coveredTags + volumePoints;
}

function requireArgsInBounds(tagsCount: number, tagCap: number): void {
  if (!Number.isInteger(tagsCount) || tagsCount < 1) {
    throw new DomainError(
      'corrupt',
      `Tag vocabulary out of bounds: need an integer tagsCount >= 1, got ${tagsCount}.`,
    );
  }
  if (!Number.isInteger(tagCap) || tagCap < 1) {
    throw new DomainError(
      'corrupt',
      `Tag cap out of bounds: need an integer tagCap >= 1, got ${tagCap}.`,
    );
  }
}
