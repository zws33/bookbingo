# Scoring Model

How a member's score is computed from their readings. Storage-independent.

## Formula

```
S = k + Σᵢ Σ_{j=2}^{cᵢ} ρ(j)
```

- `S` — the member's score.
- `k` — tags holding at least one book.
- `N` — size of the challenge's tag vocabulary.
- `cᵢ` — books counted under tag `i`.
- `ρ(j)` — value of the j-th book within a tag, defined for `j ≥ 2`.

The first book in a tag is the `+1` in `k`. The inner sum starts at `j = 2`, so coverage and repeats never double-count.

## Engines

`SHIFTED_HARMONIC` is the only engine registered in `domain/scoringEngines.ts`.
Any engine shares the formula above and supplies its own ρ(j). Which one scores
a challenge is a `challenge_scoring_config` row, read on every scoring call; a
challenge with no row is scored with the default, `SHIFTED_HARMONIC`.

## SHIFTED_HARMONIC

```
ρ(j) = y · a / (j − 2 + a)
y    = y_min + (y_max − y_min) · (k−1)/(N−1)

y_min = 0.45        y_max = 0.75        a = 2
```

- `y` is `ρ(2)`, the value of a tag's first repeat. The curve is set by `y` because `y` is the quantity a member experiences directly.
- `a` in the numerator is the scale forced by `ρ(2) = y`, so a tag's first repeat is worth `y` whatever the shift is.
- The `1/j` tail holds a tag's volume to logarithmic growth, which is why the curve is harmonic rather than a power law: with `ρ(j) = 1/j^p` and the exponent derived from `y`, bounding one tag's volume needs `p > 1`, which caps `y_max` at 0.5.
- `a > 0` is an invariant, not a preference: at `a = 0` the denominator is zero at the first repeat. `a ≥ 1` is the preference.
- All three are module constants in `domain/shiftedHarmonic.ts`, asserted in bounds at import. Only `N` is supplied per call, by `scoring/scoreCalculator.ts` from the challenge's tag count, so scoring itself takes only readings. An engine owns its own parameters; they become per-challenge the day they move to a column.
- The ramp divides by `N−1`, not `N`, so both ends are hit exactly. With `k/N` a reader at `k = 1` lands above `y_min` rather than on it, and `y_min` would not mean what it says. `k = 0` is unreachable: no books, no repeats, score 0.
- The three parameters are provisional. No reading data has validated them, and there are no calibration tables for this curve.

## Invariants

1. **I1 — more is always better.** Every book strictly increases the score.
2. **I2 — repeats pay less each time.** `ρ(j)` is positive and gets smaller as `j` grows. Each repeat in a tag is worth less than the one before, and never zero.
3. **I3 — coverage sets the decay rate.** Broader coverage decays slower: `ρ(j)` rises with `k` for every `j`.

All three hold on one constraint: **`y` may depend on how many tags are covered, and must never depend on how unevenly books are spread across them.** Any measure of that unevenness — standard deviation, coefficient of variation, Gini coefficient, books per tag — breaks I1, because adding a book can worsen the spread even as it adds to the total.

Given that constraint, both possible moves are covered:

- A repeat leaves `k` and `y` unchanged, so the score rises by exactly `ρ(cᵢ+1)`, which is positive by I2.
- A new tag raises `k` by one and raises `y`, so the score rises by the 1 point for the new tag plus whatever every existing repeat gains from the higher `y`, which is never negative by I3.

Covering a new tag is therefore always worth at least 1 point, with no special case.

## Parameter bounds

Consequences of the invariants, not preferences. Reject a challenge whose values violate them.

1. `0 < y_max < 1`. At `y_max = 1` a tag's first repeat is worth a full new tag, so I2 is gone. Above 1 a repeat outvalues covering a new tag, inverting it.
2. `y_min ≤ y_max`. Reversed, `ρ(j)` falls as coverage rises, so covering a new tag devalues every repeat already banked and the 1 point gained can be outweighed. This is the defect the balance factor had, re-entering through configuration.
3. `y_min = y_max` is legal. Coverage stops modulating `ρ(j)`, I1 and I2 still hold, and I3 becomes non-strict.
4. `a > 0`. At `a = 0` the denominator is zero at `j = 2`.
5. `N ≥ 2`. A product bound rather than one derived from the invariants, and the reason the ramp may divide by `N−1` without a guard.

## Coverage

- A tag is covered when it holds at least one book, whatever claimed it.
- A freebie claiming `m` tags yields the same tag counts as `m` single-tag books, and scores identically. Scoring has no freebie branch.
- The tags a freebie may claim are uncapped. Reaching `k = N` in a single reading is a legal move and is rewarded as one.
- `N` is the challenge's vocabulary size, passed into the scoring call. Never read from `TILES`.

## Tag-plan optimizer

Members choose up to `tag_cap` tags per reading from the tags that reading could
plausibly claim. Because coverage and balance both pay, tagging greedily per
book leaves points on the table. `functions/src/domain/` holds two planners over
the `TagPlanner` type in `tagPlan.ts`, neither wired to a caller yet:
`optimizeTagPlan` (two-phase greedy plus a repair pass) and
`optimizeTagPlanExactly` (min-cost flow). Against an exhaustive oracle over 30k
instances per regime, the heuristic is short on 0.08% of wide-pool and 0.66% of
sparse instances, worst gap 0.25 of a point; the flow planner is short on none.

With `tagsCount = N`, `tagCap = C`, candidate sets `A_r`, chosen `x_r`, counts
`cᵢ`, coverage `k`:

1. **Marginal value** of the j-th book in a tag is `μ(1) = 1` and
   `μ(j) = ρ(j)` for `j ≥ 2`, strictly decreasing because
   `μ(2) = y ≤ y_max = 0.75 < 1`.
2. **Every slot is filled.** Both branches of adding a tag are strictly
   positive, so `|x_r| = min(C, |A_r|)` exactly and `|x_f| = |A_f|` for the
   freebie. The book budget is a constant once the freebie is chosen; the only
   decision is _which_ tags.
3. **Balance is a consequence of `μ`'s concavity, never a term.** At fixed `k`
   and budget, counts differing by at most 1 maximize the sum. Any unevenness
   measure would break I1.
4. **"Fewest books wins" is the whole of phase 2.** `μ` decreases in `c` for
   every `y`, so phase 2 never evaluates `y`, the ramp, or the engine. Count `0`
   sorts first, which is why coverage outranks any repeat.
5. **Greedy alone does not maximize `k`.** `A₁ = {a}`, `A₂ = {a,b}`, `C = 1`: a
   greedy taking `a` for reading 2 strands reading 1 at `k = 1` where `k = 2` is
   reachable. Phase 1 is therefore a matching, not a greedy.
6. **Freebie bound.** Removing one book costs at most `μ(1) = 1`, so
   `S_f ≤ S₀ + (|A_f| − min(C,|A_f|))`. This prunes the freebie search.
7. **Maximum coverage is optimal at a fixed book budget, and only there.** The
   budget is set by which reading takes the freebie, so a narrower exemption can
   reach one more tag with fewer books and still score less. `N = 7`, `C = 1`,
   pools `{t2} {t2,t3,t4} {t4} {t0,t6} {t5}`: exempting the 3-tag pool gives 7
   books at `k = 5` for 6.30, exempting `{t0,t6}` gives 6 books at `k = 6` for
   6.00. A budget solver may assume coverage-first, `searchFreebies` may order
   candidates only by score, and no test may assert that a plan's coverage is
   the widest any plan reaches.
8. **The repair pass stalls on plateaus.** It takes only strictly improving
   moves, and the optimum can sit across a run of neutral ones. `N = 4`,
   `C = 1`, pools `{t3,t5,t6} {t6,t7} {t3} {t7} {t3,t7}`: reaching 6.25 needs
   `t7→t6` then `t3→t7`, each worth exactly zero. Accepting neutral moves
   roughly halves the gap without closing it, which is why the exact planner is
   min-cost flow rather than a better local search.

Constraints on changing this code:

- `repeatValue` in `shiftedHarmonic.ts` is the one definition of `ρ(j)` and the
  engine's inner loop reads it. **Preserve its operation order** as
  `(coverageRamp(k, tagsCount) * shift) / (j - 2 + shift)`: the calibration case
  `rho(2) is exactly y, at every coverage` asserts strict float equality.
- The oracle test is where accuracy is established. Never assert the heuristic
  exact on any tier — at `N ≤ 6`, `R ≤ 4`, `pool ≤ 5` its gap rate is 0.08%, so
  that assertion is a flake. Keep the suite under ~2s; `pnpm test` runs it.
- The flow planner costs `O(R·C·(R+T)²)` per solve, with `searchFreebies` adding
  up to a factor of `R`: 2.8ms at `R = 25`, 98ms at `R = 100`, 479ms at
  `R = 200`, 6.1s at `R = 400`, against the heuristic's 1.3ms, 6.6ms, 12ms,
  58ms. `R` is one member's readings in one challenge, not the challenge's, so
  the operating point is `R ≈ 20–60` and the exact planner is the better
  default.
- Both planners turn on the order of the `candidates` map. Reordering readings
  changes the heuristic's score on 266 of 300 sparse instances, spread up to
  0.75. Sort on a stable key before calling if two members with equal candidate
  sets must get equal advice.

## Verification

- I1 — brute force over random states crossed with three move types: a repeat, a new tag, and a multi-tag book at `tag_cap`. The smallest score change across 5,000 trials at `N = 25` is asserted positive.
- I2 — repeat values strictly decreasing and never zero at fixed coverage, across a range of `k`.
- I3 — `ρ(j)` asserted rising across every `k` from 2 to `N`, for one family of distributions: one tag at depth `j` and the rest at 1. Other families are still unchecked.
- Closed forms rather than recorded numbers: one tag of depth `d` sums to `2y(H(d) − 1)`, `ρ(a + 2)` is half of `ρ(2)`, and `ρ(3)/ρ(2) = a/(1+a)` at every `k`.
- Switching a challenge's engine is an `update` to `challenge_scoring_config`, not a migration. No score is persisted, so the whole history rescores on the next read. Only one engine is registered, so there is nothing to switch to today.
- Reference profiles pin magnitudes, not design claims. Re-derive their expected values rather than preserving them.
