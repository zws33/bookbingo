# Unified reading model — implementation plan

Delivers `docs/reading-model-intent.md` against `functions/`, using `prototype/reading-api/` as the reference implementation. Delete this file when the work ships; `prototype/` goes with it.

Status: `0011_reading_tag_sets.sql` is applied to `test_db`; steps 2-12 are
outstanding. The optimizer it feeds is in `functions/src/domain/` and still
unwired — see `docs/scoring-model.md` for the facts its search depends on.
`prototype/reading-api/` is untracked and local to one machine.

Shipped as a stack of PRs, one per step or adjacent pair. Branches are
`reading-model/NN-<name>`.

## Objective

Collapse `readings` and `tbr_entries` into one entity carrying two tag sets — eligible and scoring, scoring ⊆ eligible — and wire the tag-plan optimizer to it. No status column: `commitment` is derived from the two sets on read.

Nothing ports from the prototype's `src/domain/`: those four files are the same code as `functions/src/domain/` modulo import paths. `optimizerFlow.ts` exists only on our side and stays the default planner — at `R ≈ 20–60` it costs tens of milliseconds and is exact.

## Decisions

1. **The tag cap moves into the database.** Once each tag edit is its own request, a handler-side count is racy. The trigger takes `for update` on the `readings` row, which is what actually serializes two concurrent adds; a bare count under MVCC does not.
2. **`read_at` becomes nullable, keeps its meaning.** A library entry has no read date. Ordering becomes `read_at desc nulls last`, so claims stay newest-first and library entries sort last. Not a scoring input, before or after.
3. **`notes` moves to `readings`.** Dropping it would delete what a member typed.
4. **The backfill assumes clean data rather than gating on a pre-flight.** Verified against staging and prod on 2026-12-15: no duplicate readings for one book, no TBR entry colliding with a reading for the same book, no non-freebie reading over its challenge's `tag_cap`. The migration carries no pre-flight query. If any of those is ever false the backfill aborts and rolls back whole — a failed migration, not damaged data.
5. **The V2 suffixes come off in the same cut.** These callables break anyway.
6. **The backfill lands before anything reads the new tables.** `reading_eligible_tags` and `reading_scoring_tags` are empty until it runs, so a deploy that reads them first shows members an empty library and a zero score. It is step 5, not the last step.

## Files to change

| Path                                               | Change                                        |
| -------------------------------------------------- | --------------------------------------------- |
| `db/migrations/<ts>_unify_readings.sql`            | Backfill, uniqueness                          |
| `db/migrations/<ts>_drop_tbr.sql`                  | Drops, after the backfill is verified in prod |
| `functions/src/readings/store.ts`                  | `tagIds` → two sets; `update` → eight methods |
| `functions/src/readings/present.ts`                | `commitment`, `tagBudget`, both tag sets      |
| `functions/src/readings/handler.ts`                | Per-tag-set operations, freebie move          |
| `functions/src/readings/validate.ts`               | Cap check leaves; distinct check stays        |
| `functions/src/workspace/`                         | New: the private member view                  |
| `functions/src/optimizer/`                         | New: `recommend` and `applyPlan`              |
| `functions/src/scoring/present.ts`                 | `toScoringInputs` filters unscored readings   |
| `functions/src/library/handler.ts`                 | Project scoring tags only                     |
| `functions/src/common/limits.ts`                   | One limit, not two                            |
| `functions/src/index.ts`                           | Retire 5 TBR callables, add ~11               |
| `functions/src/tbr/`                               | Deleted at step 11                            |
| `app/web/src/data/{readings,tbr,library,score}.ts` | Client contract                               |

## Migration SQL

Both new files are `YYYYMMDDHHMMSS_<name>.sql`, created by
`pnpm run db:new unify_readings` and `pnpm run db:new drop_tbr`, which assign
the timestamp. No new file uses the `NNNN_` prefix of `0001`-`0011`: added
after `20261214194734_app_role.sql` it sorts lower and fails `--strict`.

### 0011_reading_tag_sets.sql

Applied. Read `db/migrations/0011_reading_tag_sets.sql`; it is merged and
must not be edited.

### unify_readings

`lock_timeout` because the scoring-tag insert takes `for update` on every
reading through the cap trigger, and the final `alter table` takes ACCESS
EXCLUSIVE.

```sql
set lock_timeout = '5s';

-- Every tag a reading claims today is both eligible and scoring: the claim is
-- the evidence the member judged it eligible.
insert into reading_eligible_tags (reading_id, challenge_id, tag_id)
select reading_id, challenge_id, tag_id from reading_tags;

insert into reading_scoring_tags (reading_id, challenge_id, tag_id)
select reading_id, challenge_id, tag_id from reading_tags;

-- A TBR entry becomes a reading with no scoring tags: a candidate, which is
-- what it already was. The entry's id carries over, as `tbr.promote` already
-- does, so a client holding one still resolves it.
insert into readings (id, challenge_id, user_id, book_id, notes, read_at, created_at, updated_at)
select e.id, e.challenge_id, e.user_id, e.book_id, e.notes, null, e.added_at, e.updated_at
  from tbr_entries e
 where not exists (
   select 1 from readings r
    where r.challenge_id = e.challenge_id
      and r.user_id = e.user_id
      and r.book_id = e.book_id
 );

-- Planned tags become eligible, never scoring. Joining on the book rather than
-- the id covers both cases in one statement: for a moved entry the reading id
-- equals the entry id, and for one whose book was already logged the tags land
-- on the reading that survived.
insert into reading_eligible_tags (reading_id, challenge_id, tag_id)
select r.id, t.challenge_id, t.tag_id
  from tbr_entry_tags t
  join tbr_entries e on e.id = t.tbr_entry_id
  join readings r
    on r.challenge_id = e.challenge_id
   and r.user_id = e.user_id
   and r.book_id = e.book_id
    on conflict (reading_id, tag_id) do nothing;

-- Notes from a collided entry, where the surviving reading had none. Decision
-- 4 records that no pair carries two.
update readings r
   set notes = e.notes
  from tbr_entries e
 where e.challenge_id = r.challenge_id
   and e.user_id = r.user_id
   and e.book_id = r.book_id
   and r.id <> e.id
   and e.notes is not null
   and r.notes is null;

-- A book counts once toward a member's score. Last, because the TBR move has
-- to land first. Step 3 maps this constraint before the migration creates it,
-- so a duplicate log from the still-deployed code surfaces as a `DomainError`.
alter table readings
  add constraint readings_one_per_book unique (challenge_id, user_id, book_id);
```

### drop_tbr

Separate and applied only once `unify_readings` is verified against prod data: these drops are not recoverable from the schema.

```sql
set lock_timeout = '5s';

drop table tbr_entry_tags;
drop table tbr_entries;
drop table reading_tags;
```

## Ordered steps

1. **0011.** Done — applied to `test_db`. The new tables are still unreferenced.
2. **`store.ts`.** `Reading.tagIds` → `eligibleTagIds` + `scoringTagIds`. `SELECT_READINGS` cannot add a second left join — two joins to two tag tables multiply rows; use subquery aggregates. Add `addEligibleTag`, `removeEligibleTag`, `replaceEligibleTags`, `addScoringTag`, `removeScoringTag`, `replaceScoringTags`, `moveFreebie`, `applyPlan`; drop `update`. `remove` grows to three ordered deletes: scoring, eligible, reading.
3. **`WRITE_ERRORS`.** Map `reading_scoring_tags_reading_id_challenge_id_tag_id_fkey` (not eligible), `reading_scoring_tags_cap`, `readings_freebie_cap`, `readings_one_per_book`. The triggers set `constraint` explicitly so `common/pgErrors.ts` needs no change in shape. `*.db.test.ts` is where each is proved reachable.
4. **`applyPlan` statement order.** Clear the member's scoring rows, clear the freebie, set the new freebie, then insert scoring tags — last. Clearing the freebie after an insert trips the cap trigger on whatever the previous plan had over cap. The same order satisfies `readings_one_freebie_idx`. Iterate the plan's readings in a consistent order: the cap trigger takes `for update` per reading, so two concurrent `applyPlan` calls deadlock otherwise.
5. **`unify_readings`.** Here, not last — decision 6. Nothing deployed reads the new tables yet, so the data backfill is invisible; `readings_one_per_book` is the one part the live code can hit, which is why step 3 precedes it.
6. **`present.ts`.** `commitment` from the two set sizes; `tagBudget` as `isFreebie ? eligible.length : min(tagCap, eligible.length)`. Both are derived per read and stored nowhere.
7. **`handler.ts`.** One handler per store method. Each keeps `requireWritableChallenge` (`reading.write.own` + `statusAllows('readingWrite')`), `requireEditableReading` (rank comparison, rule 18 — the prototype has no admin path and proves nothing here), and its `logEvent`/`reportWriteFailure` pair. `create` takes only `bookId`. `validateReadingTags` loses the cap branch.
8. **`scoring/present.ts`.** `toScoringInputs` filters `scoringTagIds.length > 0`. A reading with no scoring tags is not a book the score counts. This changes `totalBooks` for any existing reading that has no tags — confirm there are none in prod before shipping it.
9. **`library/handler.ts` and `readings.leaderboard`.** Project scoring tags only. `LibraryReader.tagIds` currently carries whatever a reading holds; under two sets that would publish a member's private deliberation.
10. **`workspace/` and `optimizer/`.** The prototype's `workspace.ts` is a service layer with no counterpart here: it splits into `workspace/handler.ts` (both tag sets, freebie, score) and `optimizer/handler.ts` (`recommend`, writing nothing; `applyPlan`). Inject the planner, defaulting to `optimizeTagPlanExactly`. `recommend` reads the chosen freebie back out of the plan — the planner signals it by assigning exactly one reading more than `tagCap`.
11. **`index.ts` and the client.** Retire the five TBR callables, drop the V2 suffixes, add the new ones. Delete `functions/src/tbr/` and `app/web/src/data/tbr.ts`.
12. **`drop_tbr`**, once `unify_readings` is verified in prod.

## Validation

- `pnpm run test:db` after steps 1, 3, 5 and 12 — it is the only thing that exercises a constraint or a trigger.
- A db test per invariant, each asserting the mapped `DomainError` and not just a throw: scoring a non-eligible tag; dropping an eligible tag under a scoring one; a cap-exceeding add; clearing the freebie off an over-cap reading; two readings for one book; a tag from another challenge.
- Concurrency: two overlapping transactions each adding a scoring tag at `cap - 1`, asserting one commits and one is rejected. This is the test that justifies the trigger over a handler check — without `for update` it fails.
- Handler tests use the existing fake-repository pattern, whose methods reject unless overridden.
- `pnpm run format`, then `pnpm run verify`.
