# Tag-plan optimizer — approach B (two-phase greedy)

Status: two planners implemented, neither wired to a caller. Delete this file when one ships, moving the facts under "The math the implementation relies on" into `docs/scoring-model.md` first — they are the only record of why the search has the shape it has.

- `optimizer.ts` — `optimizeTagPlan`, the two-phase heuristic plus a repair pass. Fast, not exact.
- `optimizerFlow.ts` — `optimizeTagPlanExactly`, min-cost flow. Exact, and polynomial where the oracle is exponential.
- `tagPlan.ts` — the `TagPlanner` type both satisfy, argument validation, the objective, and the freebie search they share.

Measured against an exhaustive oracle, 30k instances per regime: the heuristic is short on 0.08% of wide-pool instances and 0.66% of sparse ones, worst gap 0.25 of a point. The flow planner is short on none.

## Context

Members choose up to `tag_cap` tags per reading from the tags that reading could plausibly claim. The choice is consequential and non-obvious: under `SHIFTED_HARMONIC` the score is `k + y(k)·Σ 2(H(cᵢ)−1)`, so coverage and balance both pay, and a member tagging greedily per-book leaves points on the table. This adds pure domain functions that take the candidate tag sets and return an assignment: `optimizeTagPlanExactly` maximizes the score, `optimizeTagPlan` comes within a fraction of a point.

Scope for this iteration: `functions/src/domain/` plus tests. No callable, no repository, no storage for the candidate sets, no `lib/` package, `SHIFTED_HARMONIC` only. No runtime gap or optimality reporting — the oracle test is where accuracy is established.

## The math the implementation relies on

With `tagsCount = N`, `tagCap = C`, candidate sets `A_r`, chosen `x_r ⊆ A_r`, counts `cᵢ`, coverage `k`:

1. **Marginal value of the j-th book in a tag** is `μ(1) = 1`, `μ(j) = ρ(j) = y(k)·a/(j−2+a)` for `j ≥ 2`. Strictly decreasing, since `μ(2) = y(k) ≤ y_max = 0.75 < 1`.
2. **Every slot is always filled.** Both branches of adding a tag are strictly positive, so `|x_r| = min(C, |A_r|)` exactly, and `|x_f| = |A_f|` for the freebie. The book budget `M` is a constant once the freebie is chosen; the only decision is _which_ tags.
3. **Balance follows from concavity of `μ`, not from a balance term** — at fixed `k` and `M`, counts differing by at most 1 maximize the sum. Adding any unevenness measure would break I1 (`docs/scoring-model.md` §Invariants), so this must stay a consequence, never a term.
4. **"Fewest books wins" is the whole of phase 2.** Because `μ` is decreasing in `c` for every `y`, picking the eligible tag with the lowest current count is the best marginal — so phase 2 never evaluates `y`, the ramp, or the engine. Count `0` sorts first, which is also why coverage outranks any repeat.
5. **Greedy alone does not maximize `k`.** `A₁ = {a}`, `A₂ = {a,b}`, `C = 1`: a greedy that takes `a` for reading 2 strands reading 1 at `k = 1`, where `k = 2` is achievable. Hence phase 1 is a matching, not a greedy.
6. **Freebie bound.** Removing one book costs at most `μ(1) = 1`, so `S_f ≤ S₀ + (|A_f| − min(C,|A_f|))` where `S₀` is the best no-freebie score. This prunes the freebie search.
7. **Maximum coverage is optimal at a fixed book budget, and only there.** `μ(1) = 1` beats every repeat, so within one budget coverage always wins. `M` is set by which reading takes the freebie, so there are `R+1` budgets and a narrower exemption can reach one more tag with fewer books and still score less. `N = 7`, `C = 1`, pools `{t2} {t2,t3,t4} {t4} {t0,t6} {t5}`: exempting the 3-tag pool gives 7 books at `k = 5` for 6.30, exempting `{t0,t6}` gives 6 books at `k = 6` for 6.00. A budget solver may assume coverage-first; `searchFreebies` may order its candidates only by score, and a test may not assert that a plan's coverage is the widest any plan reaches.
8. **The repair pass stalls on plateaus.** It takes only strictly improving moves, and the optimum can sit across a run of score-neutral ones. `N = 4`, `C = 1`, pools `{t3,t5,t6} {t6,t7} {t3} {t7} {t3,t7}`: reaching 6.25 needs `t7→t6` and then `t3→t7`, each worth exactly zero. Accepting neutral moves roughly halves the gap without closing it, which is why the exact planner is min-cost flow rather than a better local search.

## Files

- `functions/src/domain/shiftedHarmonic.ts` — export `repeatValue(tagsCount, k, j)` returning `ρ(j)`, and call it from the engine's inner loop so the formula has one definition. **Preserve operation order** as `(coverageRamp(k, tagsCount) * shift) / (j - 2 + shift)`: the calibration case `rho(2) is exactly y, at every coverage` asserts strict float equality and depends on it.
- `functions/src/domain/tagPlan.ts` — the `TagPlanner` and `BudgetSolver` types, `buildBudgets`, `scoreBookCounts`, `scoreUpperBound`, `searchFreebies`. One definition of the objective and of the freebie pruning, which both planners read.
- `functions/src/domain/optimizer.ts` — the heuristic's three phases.
- `functions/src/domain/optimizerFlow.ts` — the min-cost-flow solve.
- `functions/src/domain/optimizer.test.ts` — covers both planners.

No change to `scoringEngines.ts`, `engine.ts`, `scoring/`, or `index.ts`. Neither planner is wired to anything yet.

## Public surface

```ts
export function optimizeTagPlan(
  candidates: ReadonlyMap<string, ReadonlySet<string>>,
  tagsCount: number,
  tagCap: number,
): Map<string, string[]>;
```

Keyed by reading id, not index-aligned, so a caller never has to hold a
parallel array. The assignment is the whole result: `score` is a function of
the readings a member has configured and belongs to the engine, and the
exempted reading is the only one assigned more than `tagCap` tags, so both are
derivable and neither is returned. Reject with `DomainError('corrupt', …)`:
`tagsCount < 1`, `tagCap < 1`, or more distinct candidate tags than
`tagsCount`.

## Ordered steps

1. **Export `repeatValue`** from `shiftedHarmonic.ts` and reroute the engine loop through it. Run `pnpm --filter @bookbingo/functions test` — the existing calibration suite is the regression check on the refactor.
2. **Validation and slot expansion.** Build `slots: {reading, candidates}[]` with `min(C, |A_r|)` entries per reading. Freebie handling comes in step 5.
3. **Phase 1 — maximize coverage.** Kuhn's augmenting-path matching from slots to tags, each tag capacity 1. The result is `k_max` exactly. A matching cannot place a tag twice, so the "no duplicate tag within a reading" rule needs no separate guard here.
4. **Phase 2 — place the remaining `M − k_max` slots.** Process readings most-constrained-first (`|A_r| − m_r` ascending, then reading index); for each slot take the eligible tag with the fewest books that the reading does not already hold, tie-broken by tag id for determinism. Fact 4 is why no scoring call is needed. Score the finished assignment once, via `repeatValue`.
5. **Freebie search.** Solve with no freebie for `S₀`, then candidates with `|A_f| > C` in descending `|A_f|`, stopping when `best ≥ S₀ + (|A_f| − C)` by fact 6. Keep the best.
6. **Write the test suite** (next section) and run it. This is the decision point for step 7.
7. **Done, step 6 showed a gap:** a 1-swap repair pass — for each held tag, try each eligible unheld tag, accept strict improvements, sweep to a fixed point under an iteration cap, scoring by incremental delta rather than rescoring. It narrows the gap without closing it; fact 8 is why. `optimizerFlow.ts` is the exact alternative.

## Verification

`functions/src/domain/optimizer.test.ts`, in `node:test`/`node:assert` style matching `shiftedHarmonic.test.ts` (bare `Math.random()`, many iterations, failing values serialized into the assertion message):

1. **Engine agreement** — for every generated instance, `shiftedHarmonic(N)(assignments.map(tags => ({tags, isFreebie})))` scores within `1e-12` of `plan.score`. This is the load-bearing test: it pins the optimizer's internal `μ` arithmetic to the real engine rather than to a second copy of the formula.
2. **Feasibility** — `x_r ⊆ A_r`; no duplicate tag within a reading; `|x_r| = min(C,|A_r|)` for non-freebie and `|A_f|` for the freebie; at most one freebie.
3. **Coverage is among the optimum's** — the oracle reports the coverages of its max-scoring plans and the plan's coverage must be one of them. Not the widest coverage any plan reaches: fact 7.
4. **Oracle** — exhaustive DFS over every choice of every reading crossed with every freebie choice. Two generators: wide pools, and a sparse one (pools small against `N`, more readings than tags, `C ∈ {1,2}`) which is where the heuristic's gap lives and which stays cheap to brute-force, because few combinations fit a small pool. `optimizeTagPlanExactly` asserts a zero gap on both. `optimizeTagPlan` asserts only that it loses under a whole point — a point is a tag, so losing one would be a coverage bug and not the plateau — and reports its rate and worst gap as a diagnostic. Asserting the heuristic exact on any tier is a flake: at `N ≤ 6`, `R ≤ 4`, `pool ≤ 5` its gap rate is 0.08%. Keep the suite under ~2s, since `pnpm test` runs it.
5. **Ceiling** — on larger instances, assert `plan.score` does not exceed the unconstrained ceiling: `k* = min(N, M)`, balanced counts `q = ⌊M/k*⌋` with `s = M mod k*`, summed through `repeatValue` so it stays shift-agnostic.
6. **Fixed cases** — the fact-5 instance (`A₁={a}`, `A₂={a,b}`, `C=1`) asserting `k = 2`; empty `candidates` → score 0; a reading with an empty candidate set → `[]` assignment, still counted as a book by the engine; a freebie that reaches `k = N` in one reading.
7. **Diagnostic, not asserted** — monotonicity under added eligibility. A heuristic may legitimately violate it even while scoring near-optimally, so record the observation rather than failing the build on it.

Then `pnpm run format` and `pnpm run verify`.

## Risks

- **The heuristic is not exact, and the suite records the gap rather than asserting it away.** Worst 0.25 of a point, on 0.08% of wide-pool and 0.66% of sparse instances. Phase 2's static ordering and phase 3's strict-improvement filter both contribute; fact 8 covers the latter.
- **The flow planner costs `O(R·C·(R+T)²)` per solve** — one Dijkstra per book over a graph of `R + T + 2` nodes — and `searchFreebies` adds up to a factor of `R` on top of that, which the bound prunes in practice. Cubic in `R` for a fixed tile count; measured growth between `R = 200` and `R = 400` puts the realized exponent near 3.7. Timings: 2.8ms at `R = 25`, 98ms at `R = 100`, 479ms at `R = 200`, 6.1s at `R = 400`, against the heuristic's 1.3ms, 6.6ms, 12ms, 58ms.
- **`R` is one member's readings in one challenge**, not the challenge's. `readingsRepo.list(challengeId, userId)` sets the scope and `readings_one_freebie_idx` is per `(challenge, member)`, so a six-person club with 40 books each is six calls at `R = 40`. That puts the operating point at `R ≈ 20–60`, where the exact planner costs tens of milliseconds and is the better default.
- **Both planners turn on the order of the `candidates` map.** Reordering the readings changes the heuristic's score on 266 of 300 sparse instances, spread up to 0.75. Sort on a stable key before calling if two members with equal candidate sets must get equal advice.
- **The refactor in step 1 touches a strict-equality calibration test.** Preserving operation order is a hard requirement, not a style preference.
- `optimizeTagPlan` is dead code until a caller exists. Intentional for this iteration, but it means `verify` is the only thing exercising it.
