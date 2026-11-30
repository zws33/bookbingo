import { repeatValue } from './shiftedHarmonic.js';
import {
  buildBudgets,
  scoreBookCounts,
  searchFreebies,
  type BookCounts,
  type ReadingBudget,
  type ScoredAssignment,
  type TagPlanner,
} from './tagPlan.js';

/**
 * Relaxation epsilon. Arc costs are `1 - rho`, so they differ by far more than
 * this; it only stops a float tie from being treated as an improvement and
 * re-running Dijkstra forever.
 */
const epsilon = 1e-12;

interface Arc {
  to: number;
  capacity: number;
  cost: number;
  twin: number;
}

/**
 * The exact tag planner, same contract as `optimizeTagPlan`.
 *
 * Min-cost flow over source -> reading -> tag -> sink. A reading's arc from the
 * source carries its budget; its arc to a tag has capacity 1, which is what
 * stops a duplicate. A tag's arcs to the sink are one per book it could hold,
 * priced `1 - mu(j)` for the j-th: `mu(1) = 1` and `mu(j) = rho(j)` after, so
 * cost rises with depth. That convexity is what makes successive shortest paths
 * exact rather than greedy — the j-th cheapest path fills the j-th book.
 *
 * Costs are `1 - mu` rather than `-mu` to keep every arc non-negative, which
 * Dijkstra needs. Every solve pushes the same `M` units, so the constant shifts
 * the total and not the argmax.
 */
export const optimizeTagPlanExactly: TagPlanner = (
  candidates,
  tagsCount,
  tagCap,
) =>
  searchFreebies(
    buildBudgets(candidates, tagsCount, tagCap),
    tagsCount,
    solveByFlow,
  ).assignments;

/**
 * `rho` reads the coverage it is pricing, which the flow has not computed yet.
 * The first book in a tag costs 0 and every repeat costs at least
 * `1 - y_max = 0.25`, so maximum coverage comes out whatever coverage `rho` was
 * priced at — solve once to learn it, then once more to price it right.
 */
function solveByFlow(
  budgets: readonly ReadingBudget[],
  tagsCount: number,
): ScoredAssignment {
  const tags = [...new Set(budgets.flatMap((b) => b.eligibleTags))].sort();
  const emptyPlan = {
    assignments: new Map(budgets.map(({ id }) => [id, [] as string[]])),
    score: 0,
  };
  if (tags.length === 0) {
    return emptyPlan;
  }

  const probe = routeFlow(budgets, tags, tagsCount, tagsCount);
  if (probe === undefined) {
    return emptyPlan;
  }
  const solved =
    probe.coveredTags === tagsCount
      ? probe
      : (routeFlow(budgets, tags, tagsCount, probe.coveredTags) ?? probe);

  return {
    assignments: solved.assignments,
    score: scoreBookCounts(solved.bookCounts, tagsCount),
  };
}

interface Routed {
  assignments: Map<string, string[]>;
  bookCounts: BookCounts;
  coveredTags: number;
}

function routeFlow(
  budgets: readonly ReadingBudget[],
  tags: readonly string[],
  tagsCount: number,
  pricedCoverage: number,
): Routed | undefined {
  const readingCount = budgets.length;
  const tagCount = tags.length;
  const tagIndex = new Map(tags.map((tag, i) => [tag, i]));
  const source = 0;
  const firstReading = 1;
  const firstTag = firstReading + readingCount;
  const sink = firstTag + tagCount;

  const arcs: Arc[][] = Array.from({ length: sink + 1 }, () => []);
  const connect = (
    from: number,
    to: number,
    capacity: number,
    cost: number,
  ): void => {
    arcs[from]!.push({ to, capacity, cost, twin: arcs[to]!.length });
    arcs[to]!.push({
      to: from,
      capacity: 0,
      cost: -cost,
      twin: arcs[from]!.length - 1,
    });
  };

  let books = 0;
  const reachableBy = new Int32Array(tagCount);
  budgets.forEach((budget, reading) => {
    if (budget.tagBudget === 0) {
      return;
    }
    books += budget.tagBudget;
    connect(source, firstReading + reading, budget.tagBudget, 0);
    for (const tag of budget.eligibleTags) {
      const index = tagIndex.get(tag)!;
      reachableBy[index]!++;
      connect(firstReading + reading, firstTag + index, 1, 0);
    }
  });
  if (books === 0) {
    return undefined;
  }

  // One arc per book the tag could actually hold: a reading contributes at most
  // one, so pricing deeper than that builds arcs no flow can reach.
  const marginal = (j: number) =>
    j === 1 ? 1 : repeatValue(tagsCount, pricedCoverage, j);
  for (let tag = 0; tag < tagCount; tag++) {
    const depth = Math.min(reachableBy[tag]!, books);
    for (let j = 1; j <= depth; j++) {
      connect(firstTag + tag, sink, 1, 1 - marginal(j));
    }
  }

  pushMinCostFlow(arcs, source, sink, books);

  const assignments = new Map(budgets.map(({ id }) => [id, [] as string[]]));
  const bookCounts: BookCounts = new Map();
  budgets.forEach((budget, reading) => {
    const claimed = assignments.get(budget.id)!;
    for (const arc of arcs[firstReading + reading]!) {
      if (arc.to >= firstTag && arc.to < sink && arc.capacity === 0) {
        const tag = tags[arc.to - firstTag]!;
        claimed.push(tag);
        bookCounts.set(tag, (bookCounts.get(tag) ?? 0) + 1);
      }
    }
    claimed.sort();
  });

  return { assignments, bookCounts, coveredTags: bookCounts.size };
}

/**
 * Successive shortest paths with Johnson potentials. Potentials start at zero,
 * which is admissible because every forward arc cost is non-negative, and keep
 * the residual arcs Dijkstra sees non-negative after each augmentation.
 *
 * Dijkstra is the O(V^2) scan rather than a heap: V is `readings + tags + 2`,
 * so the scan wins on constant factor and adds no dependency.
 */
function pushMinCostFlow(
  arcs: readonly Arc[][],
  source: number,
  sink: number,
  units: number,
): void {
  const size = arcs.length;
  const potential = new Float64Array(size);
  let sent = 0;

  while (sent < units) {
    const distance = new Float64Array(size).fill(Infinity);
    const cameFrom = new Int32Array(size).fill(-1);
    const cameVia = new Int32Array(size).fill(-1);
    const settled = new Uint8Array(size);
    distance[source] = 0;

    for (;;) {
      let node = -1;
      let best = Infinity;
      for (let i = 0; i < size; i++) {
        if (!settled[i] && distance[i]! < best) {
          best = distance[i]!;
          node = i;
        }
      }
      if (node === -1) {
        break;
      }
      settled[node] = 1;
      arcs[node]!.forEach((arc, index) => {
        if (arc.capacity <= 0) {
          return;
        }
        const relaxed =
          distance[node]! + arc.cost + potential[node]! - potential[arc.to]!;
        if (relaxed < distance[arc.to]! - epsilon) {
          distance[arc.to] = relaxed;
          cameFrom[arc.to] = node;
          cameVia[arc.to] = index;
        }
      });
    }

    if (distance[sink] === Infinity) {
      return;
    }
    for (let i = 0; i < size; i++) {
      if (distance[i]! < Infinity) {
        potential[i]! += distance[i]!;
      }
    }

    let push = units - sent;
    for (let node = sink; node !== source; node = cameFrom[node]!) {
      push = Math.min(push, arcs[cameFrom[node]!]![cameVia[node]!]!.capacity);
    }
    for (let node = sink; node !== source; node = cameFrom[node]!) {
      const arc = arcs[cameFrom[node]!]![cameVia[node]!]!;
      arc.capacity -= push;
      arcs[node]![arc.twin]!.capacity += push;
    }
    sent += push;
  }
}
