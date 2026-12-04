import { DomainError } from '../common/errors.js';
import { repeatValue } from './shiftedHarmonic.js';

/** The immutable input to one solve. */
export interface ReadingBudget {
  id: string;
  eligibleTags: readonly string[];
  tagBudget: number;
}

/**
 * Books per tag, holding covered tags only, so `size` is the coverage the score
 * ramps on. One instance per solve: the freebie search compares whole solves,
 * and each has to start from zero.
 */
export type BookCounts = Map<string, number>;

export interface ScoredAssignment {
  assignments: Map<string, string[]>;
  score: number;
}

/** What `optimizer.ts` and `optimizerFlow.ts` both are, so a caller can swap them. */
export type TagPlanner = (
  candidates: ReadonlyMap<string, ReadonlySet<string>>,
  tagsCount: number,
  tagCap: number,
) => Map<string, string[]>;

/** One solve at a fixed budget, which is what the freebie search varies. */
export type BudgetSolver = (
  budgets: readonly ReadingBudget[],
  tagsCount: number,
) => ScoredAssignment;

export function buildBudgets(
  candidates: ReadonlyMap<string, ReadonlySet<string>>,
  tagsCount: number,
  tagCap: number,
): ReadingBudget[] {
  requireArgsInBounds(tagsCount, tagCap);

  // Sorted, not merely collected: a count tie is broken by the first tag met,
  // so without this the plan would turn on the caller's insertion order.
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

  return budgets;
}

export function bookCount(bookCounts: BookCounts, tag: string): number {
  return bookCounts.get(tag) ?? 0;
}

/**
 * The objective both planners maximize, and the engine's score for the same
 * assignment. Drives the freebie comparison only; the engine scores the plan a
 * caller keeps.
 */
export function scoreBookCounts(
  bookCounts: BookCounts,
  tagsCount: number,
): number {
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
 * One reading may be exempted from the cap, so the search solves once with no
 * exemption and once per reading that could use one.
 *
 * The bound rises with the budget it is given — an extra book either covers a
 * new tag, which also raises what every repeat is worth, or deepens one — so
 * taking candidates in descending `extraBudget` order lets the first one the
 * bound fails to beat end the loop. The bound must ignore eligibility: pruning
 * against an earlier assignment would prune against that assignment's value,
 * which can discard the better exemption.
 *
 * Maximum coverage is optimal at a fixed budget but not across these calls: a
 * narrower exemption can reach more tags with fewer books and still score less.
 * Only `score` orders them.
 */
export function searchFreebies(
  budgets: readonly ReadingBudget[],
  tagsCount: number,
  solve: BudgetSolver,
): ScoredAssignment {
  const totalTagBudget = budgets.reduce(
    (sum, budget) => sum + budget.tagBudget,
    0,
  );

  let best = solve(budgets, tagsCount);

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
    const candidate = solve(exemptedBudgets, tagsCount);
    if (candidate.score > best.score) {
      best = candidate;
    }
  }

  return best;
}

/**
 * The best `totalTagBudget` books could reach with eligibility ignored:
 * coverage as wide as they allow, then counts within one of each other. A
 * budget of 7 over 3 tags is 3/2/2.
 */
export function scoreUpperBound(
  totalTagBudget: number,
  tagsCount: number,
): number {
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
