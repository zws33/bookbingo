# Counting scoreable sets

How many tag assignments a brute-force optimizer has to score to prove it found the best one. The count decides whether brute force is usable as a test oracle: it is fine up to about 6 readings, and unreachable past 7.

Implemented as `countConfigurations(poolWidths, tagCap)` in `scripts/lib/bruteForce.ts`. `pnpm run analyze:brute-force` prints the counts below alongside a measured cost per scoring call, so the runtime estimates come from this machine rather than from a constant.

## What generates the choices

- Each reading arrives with a **candidate list** — the tags that book could plausibly claim. A 400-page translated debut might qualify for six of the challenge's 49 tags.
- A reading claims exactly `tagCap` of its candidates, normally 3. Order doesn't matter and a reading can't claim the same tag twice, so it's a combination: "choose 3 of 6."
- Every slot is always worth filling, so a reading never claims fewer than it may. See `docs/scoring-optimizer-plan.md` §2.
- Exactly one reading is the **freebie**, and it claims _all_ of its candidates instead of `tagCap`. That's one option, not many — there's nothing to choose.
- The freebie rotates. Any reading can be the one, and which one you pick changes the score, so each choice is a separate branch to search.
- The size of the challenge vocabulary — 49 in the live challenge — does not affect the count. It changes the _score_, not how many assignments exist. Only the candidate list sizes matter.

## The formula

- Give each reading a **weight**: the number of ways it can claim `tagCap` of its candidates.
  - 6 candidates, cap 3 → "choose 3 of 6" → 20 ways.
  - 3 candidates, cap 3 → only one way → weight 1.
  - Fewer candidates than the cap → also weight 1.
- Multiply all the weights together. That's the total for one fixed freebie, times that freebie's own weight.
- For each reading that _could_ be a distinguishable freebie, the branch size is the product of all weights divided by that reading's own weight — it stops choosing and takes everything.
- Add those branches up.

In symbols, with `wᵢ` the weight of reading `i` and `c` the cap:

```
total = (Π wᵢ) × ( 1[some pᵢ ≤ c]  +  Σ        1/w_f )
         i                            f: p_f > c

```

- When every reading has more candidates than the cap and all lists are the same size `p`, it collapses to `n × C(p, c)^(n−1)`.

## Why some freebies don't count separately

- A reading with 3 candidates and a cap of 3 produces the same list whether it's the freebie or not — "claim all 3" and "choose 3 of 3" are the same claim.
- So making _any_ of those readings the freebie enumerates the identical set of assignments.
- Those branches are duplicates, not merely equal in size. They collapse into a single term, which is what the `1[...]` indicator above does.
- Skipping that collapse inflates the count. In the small example below, the naive total is 416 and the real one is 256 — a 62% overcount.

## Example: 5 readings, hand-countable

| Reading     | Candidate tags                                            | Weight (choose 3) |
| ----------- | --------------------------------------------------------- | ----------------- |
| _Babel_     | Translated, Over 500pp, Award winner, Set in Europe       | 4                 |
| _Weyward_   | Debut, Historical, Multiple POV                           | 1                 |
| _The Wager_ | Nonfiction, Survival, Award winner, Set at sea, Audiobook | 10                |
| _Piranesi_  | Fantasy, Under 300pp, Unreliable narrator                 | 1                 |
| _Trust_     | Multiple POV, Set in NYC, Award winner, Historical        | 4                 |

- All weights multiplied: 4 × 1 × 10 × 1 × 4 = **160**.
- _Babel_ as freebie: 160 / 4 = 40. _The Wager_: 160 / 10 = 16. _Trust_: 160 / 4 = 40.
- _Weyward_ and _Piranesi_ both have exactly 3 candidates, so they share one branch of 160.
- Total: 40 + 16 + 40 + 160 = **256 scoreable sets**.

## Example: 6 readings, realistic spread

Candidate counts 7, 4, 5, 6, 3, 5 with a cap of 3 — one book with a wide pool, one that barely qualifies for three tags.

- Weights: 35, 4, 10, 20, 1, 10. Product: 280,000.
- Five distinguishable freebie branches: 8,000 + 70,000 + 28,000 + 14,000 + 28,000 = 148,000.
- The 3-candidate reading adds one collapsed branch of 280,000.
- Total: **428,000**. A few seconds of brute force.

Note the shape of it: the widest-pool reading gives the _smallest_ branch. Making a 7-candidate book the freebie removes 35 choices from the search.

## Where it stops being feasible

Six candidates per reading, cap 3:

| Readings | Scoreable sets |
| -------- | -------------- |
| 4        | 32,000         |
| 5        | 800,000        |
| 6        | 19,200,000     |
| 7        | 448,000,000    |
| 8        | 10,240,000,000 |

Six readings, varying candidate pool width:

| Candidates each | Scoreable sets  |
| --------------- | --------------- |
| 4               | 6,144           |
| 6               | 19,200,000      |
| 8               | 3,304,390,656   |
| 10              | 149,299,200,000 |

- The reading count is what binds. It sits in the exponent, so each additional book multiplies the work by a full weight — 20× at 6 candidates, 56× at 8.
- Pool width matters less but still compounds: going from 6 to 10 candidates per book costs four orders of magnitude.
- A member with 20 logged books is beyond brute force by any margin. The heuristic and flow planners exist for that reason; brute force is only an oracle to check them against on small instances.

## One caveat on "unique"

- The count is of distinct _assignments_, not distinct _scores_.
- The engine reads only how many books ended up under each tag. Two different assignments that produce the same per-tag counts score identically.
- That happens whenever two readings share candidates, so the number of distinct scores is lower — how much lower depends on how the candidate lists overlap, with no clean formula.
- Deduplicating before scoring isn't worth it here: hashing the tag counts costs about as much as the scoring call it would save.
- Treat these numbers as the real cost of a brute-force run.
