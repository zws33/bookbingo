# Tag-plan optimizer — approach B (two-phase greedy)

Status: implemented in `functions/src/domain/optimizer.ts`, not wired to a caller. Delete this file when one ships, moving the six facts under "The math the implementation relies on" into `docs/scoring-model.md` first — they are the only record of why the search has the shape it has.

## Context

Members choose up to `tag_cap` tags per reading from the tags that reading could plausibly claim. The choice is consequential and non-obvious: under `SHIFTED_HARMONIC` the score is `k + y(k)·Σ 2(H(cᵢ)−1)`, so coverage and balance both pay, and a member tagging greedily per-book leaves points on the table. This adds a pure domain function that takes the candidate tag sets and returns the assignment that maximizes the score.

Scope for this iteration: `functions/src/domain/` plus tests. No callable, no repository, no storage for the candidate sets, no `lib/` package, `SHIFTED_HARMONIC` only. No runtime gap or optimality reporting — the oracle test is where accuracy is established.

## The math the implementation relies on

With `tagsCount = N`, `tagCap = C`, candidate sets `A_r`, chosen `x_r ⊆ A_r`, counts `cᵢ`, coverage `k`:

1. **Marginal value of the j-th book in a tag** is `μ(1) = 1`, `μ(j) = ρ(j) = y(k)·a/(j−2+a)` for `j ≥ 2`. Strictly decreasing, since `μ(2) = y(k) ≤ y_max = 0.75 < 1`.
2. **Every slot is always filled.** Both branches of adding a tag are strictly positive, so `|x_r| = min(C, |A_r|)` exactly, and `|x_f| = |A_f|` for the freebie. The book budget `M` is a constant once the freebie is chosen; the only decision is _which_ tags.
3. **Balance follows from concavity of `μ`, not from a balance term** — at fixed `k` and `M`, counts differing by at most 1 maximize the sum. Adding any unevenness measure would break I1 (`docs/scoring-model.md` §Invariants), so this must stay a consequence, never a term.
4. **"Fewest books wins" is the whole of phase 2.** Because `μ` is decreasing in `c` for every `y`, picking the eligible tag with the lowest current count is the best marginal — so phase 2 never evaluates `y`, the ramp, or the engine. Count `0` sorts first, which is also why coverage outranks any repeat.
5. **Greedy alone does not maximize `k`.** `A₁ = {a}`, `A₂ = {a,b}`, `C = 1`: a greedy that takes `a` for reading 2 strands reading 1 at `k = 1`, where `k = 2` is achievable. Hence phase 1 is a matching, not a greedy.
6. **Freebie bound.** Removing one book costs at most `μ(1) = 1`, so `S_f ≤ S₀ + (|A_f| − min(C,|A_f|))` where `S₀` is the best no-freebie score. This prunes the freebie search.

## Files

- `functions/src/domain/shiftedHarmonic.ts` — export `repeatValue(tagsCount, k, j)` returning `ρ(j)`, and call it from the engine's inner loop so the formula has one definition. **Preserve operation order** as `(coverageRamp(k, tagsCount) * shift) / (j - 2 + shift)`: the calibration case `rho(2) is exactly y, at every coverage` asserts strict float equality and depends on it.
- `functions/src/domain/optimizer.ts` — new, the only new module.
- `functions/src/domain/optimizer.test.ts` — new.

No change to `scoringEngines.ts`, `engine.ts`, `scoring/`, or `index.ts`. The optimizer is not wired to anything yet.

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
7. **Only if step 6 shows a real gap:** add a 1-swap repair pass — for each held tag, try each eligible unheld tag, accept strict improvements, sweep to a fixed point under an iteration cap, scoring by incremental delta rather than rescoring. Skip this step entirely if the oracle reports zero mismatches; an unneeded local search is dead weight.

## Verification

`functions/src/domain/optimizer.test.ts`, in `node:test`/`node:assert` style matching `shiftedHarmonic.test.ts` (bare `Math.random()`, many iterations, failing values serialized into the assertion message):

1. **Engine agreement** — for every generated instance, `shiftedHarmonic(N)(assignments.map(tags => ({tags, isFreebie})))` scores within `1e-12` of `plan.score`. This is the load-bearing test: it pins the optimizer's internal `μ` arithmetic to the real engine rather than to a second copy of the formula.
2. **Feasibility** — `x_r ⊆ A_r`; no duplicate tag within a reading; `|x_r| = min(C,|A_r|)` for non-freebie and `|A_f|` for the freebie; at most one freebie.
3. **Coverage is maximal** — `k` equals the matching bound computed independently.
4. **Oracle** — exhaustive DFS over every choice of every reading crossed with every freebie choice, on random tiny instances (`N ≤ 6`, `R ≤ 3`, `C ∈ {1,2,3}`, ~2000 instances). Assert `plan.score ≥ exact − 1e-9` and that the mismatch count is zero. Keep the suite under ~2s, since `pnpm test` runs it; shrink `R` before `N` if it overruns. On failure the message must serialize `{N, C, candidates}` so the instance can be pinned as a fixed case.
5. **Ceiling** — on larger instances, assert `plan.score` does not exceed the unconstrained ceiling: `k* = min(N, M)`, balanced counts `q = ⌊M/k*⌋` with `s = M mod k*`, summed through `repeatValue` so it stays shift-agnostic.
6. **Fixed cases** — the fact-5 instance (`A₁={a}`, `A₂={a,b}`, `C=1`) asserting `k = 2`; empty `candidates` → score 0; a reading with an empty candidate set → `[]` assignment, still counted as a book by the engine; a freebie that reaches `k = N` in one reading.
7. **Diagnostic, not asserted** — monotonicity under added eligibility. A heuristic may legitimately violate it even while scoring near-optimally, so record the observation rather than failing the build on it.

Then `pnpm run format` and `pnpm run verify`.

## Risks

- **Phase 2's static ordering is the only real soundness gap.** Most-constrained-first fixes the simple strandings; chained constraints can still defeat any fixed order. Step 6 measures this and step 7 is the contingency, so the risk is bounded by the plan rather than carried into the result.
- **The refactor in step 1 touches a strict-equality calibration test.** Preserving operation order is a hard requirement, not a style preference.
- `optimizeTagPlan` is dead code until a caller exists. Intentional for this iteration, but it means `verify` is the only thing exercising it.
