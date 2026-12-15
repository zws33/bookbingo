# Unified reading model — implementation plan

Delivers `docs/reading-model-intent.md` against `functions/`, using `prototype/reading-api/` as the reference implementation. Delete this file when the work ships; `prototype/` goes with it.

Status: `0011_reading_tag_sets.sql` is applied to `test_db`; steps 2-13 are
outstanding. The optimizer it feeds is in `functions/src/domain/` and still
unwired — see `docs/scoring-model.md` for the facts its search depends on.
`prototype/reading-api/` is untracked and local to one machine.

Shipped as a stack of PRs, one per step or adjacent pair. Branches are
`reading-model/NN-<name>`.

Writing a migration and applying it are separate steps here, and the ordered
steps below are the writing order. Nothing migrates or deploys on push:
`Migrate <env>` and `Deploy <env>` are `workflow_dispatch`, so main can carry
every merged PR while production still runs the old code. The application
order is in **Deploy sequence**.

## Objective

Collapse `readings` and `tbr_entries` into one entity carrying two tag sets — eligible and scoring, scoring ⊆ eligible — and wire the tag-plan optimizer to it. No status column: `commitment` is derived from the two sets on read.

Nothing ports from the prototype's `src/domain/`: those four files are the same code as `functions/src/domain/` modulo import paths. `optimizerFlow.ts` exists only on our side and stays the default planner — at `R ≈ 20–60` it costs tens of milliseconds and is exact.

## Decisions

1. **The tag cap moves into the database.** Once each tag edit is its own request, a handler-side count is racy. The trigger takes `for update` on the `readings` row, which is what actually serializes two concurrent adds; a bare count under MVCC does not.
2. **`read_at` becomes nullable, keeps its meaning.** A library entry has no read date. Ordering becomes `read_at desc nulls last`, so claims stay newest-first and library entries sort last. Not a scoring input, before or after.
3. **`notes` moves to `readings`.** Dropping it would delete what a member typed.
4. **The backfill assumes clean data rather than gating on a pre-flight.** Verified against staging and prod on 2026-12-15: no duplicate readings for one book, no TBR entry colliding with a reading for the same book, no non-freebie reading over its challenge's `tag_cap`. The migration carries no pre-flight query. If any of those is ever false the backfill aborts and rolls back whole — a failed migration, not damaged data.
5. **The V2 suffixes come off in the same cut.** These callables break anyway.
6. **The backfill is written first and applied last.** Its file is step 2, so no code is written against tables whose shape nothing has exercised. It is applied immediately before the deploy that reads them — `reading_eligible_tags` and `reading_scoring_tags` stay empty until it runs, and a deploy ahead of it would show members an empty library and a zero score.
7. **`readings_one_per_book` is its own migration, applied after that deploy.** It is the one part of the work the already-deployed code can violate, and an unmapped constraint is a 500 rather than a message. Applying it only once the code that maps it is live removes the window entirely, which splitting the file is what buys.
8. **Every backfill statement is re-runnable.** `tbr.create` and `reading.create` keep writing the old tables until step 11 ships, so rows can appear between the migration and the deploy. The guards make a second run a no-op, so it can be run again to sweep that window. `reading_tags` → `reading_scoring_tags` guards with `where not exists` rather than `on conflict`: `reading_scoring_tags_cap` is a `before insert` trigger, so it counts before a conflict is resolved and would reject rows that were about to be discarded as duplicates.

## Files to change

| Path                                               | Change                                        |
| -------------------------------------------------- | --------------------------------------------- |
| `db/migrations/<ts>_backfill_reading_tag_sets.sql` | Backfill only, re-runnable                    |
| `db/migrations/<ts>_readings_one_per_book.sql`     | The unique constraint, applied after deploy   |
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

All three new files are `YYYYMMDDHHMMSS_<name>.sql`, created by `pnpm run
db:new <name>`, which assigns the timestamp. No new file uses the `NNNN_`
prefix of `0001`-`0011`: added after `20261214194734_app_role.sql` it sorts
lower and fails `--strict`.

### 0011_reading_tag_sets.sql

Applied. Read `db/migrations/0011_reading_tag_sets.sql`; it is merged and
must not be edited.

### backfill_reading_tag_sets

`lock_timeout` because the scoring-tag insert takes `for update` on every
reading through the cap trigger. Every statement is guarded so a second run is
a no-op — decision 8.

```sql
set lock_timeout = '5s';

-- Every tag a reading claims today is both eligible and scoring: the claim is
-- the evidence the member judged it eligible.
insert into reading_eligible_tags (reading_id, challenge_id, tag_id)
select reading_id, challenge_id, tag_id from reading_tags
    on conflict (reading_id, tag_id) do nothing;

-- `where not exists`, not `on conflict`: `reading_scoring_tags_cap` is a
-- `before insert` trigger, so on a re-run it would count and reject a reading
-- already at `tag_cap` before the conflict discarded the row.
insert into reading_scoring_tags (reading_id, challenge_id, tag_id)
select rt.reading_id, rt.challenge_id, rt.tag_id
  from reading_tags rt
 where not exists (
   select 1 from reading_scoring_tags s
    where s.reading_id = rt.reading_id and s.tag_id = rt.tag_id
 );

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
-- 4 records that no pair carries two. `r.notes is null` is also what makes
-- this idempotent; on a re-run a pair created in the write window keeps the
-- reading's notes and discards the entry's, which is the one lossy case.
update readings r
   set notes = e.notes
  from tbr_entries e
 where e.challenge_id = r.challenge_id
   and e.user_id = r.user_id
   and e.book_id = r.book_id
   and r.id <> e.id
   and e.notes is not null
   and r.notes is null;
```

### readings_one_per_book

Its own file, applied only after the deploy that maps it — decision 7. The TBR
move has to have landed first, so it cannot go earlier than the backfill
either.

```sql
set lock_timeout = '5s';

alter table readings
  add constraint readings_one_per_book unique (challenge_id, user_id, book_id);
```

### drop_tbr

Separate and applied only once the backfill is verified against prod data: these drops are not recoverable from the schema.

```sql
set lock_timeout = '5s';

drop table tbr_entry_tags;
drop table tbr_entries;
drop table reading_tags;
```

## Ordered steps

1. **0011.** Done — applied to `test_db`. The new tables are still unreferenced.
2. **`backfill_reading_tag_sets`.** Written first, applied last — decision 6. Nothing is written against tables whose shape no migration has exercised, and `test:db` proves the statements and the trigger interaction in decision 8 before any code depends on them.
3. **`store.ts`.** `Reading.tagIds` → `eligibleTagIds` + `scoringTagIds`. `SELECT_READINGS` cannot add a second left join — two joins to two tag tables multiply rows; use subquery aggregates. Add `addEligibleTag`, `removeEligibleTag`, `replaceEligibleTags`, `addScoringTag`, `removeScoringTag`, `replaceScoringTags`, `moveFreebie`, `applyPlan`; drop `update`. `remove` grows to three ordered deletes: scoring, eligible, reading.
4. **`WRITE_ERRORS`.** Map `reading_scoring_tags_reading_id_challenge_id_tag_id_fkey` (not eligible), `reading_scoring_tags_cap`, `readings_freebie_cap`, `readings_one_per_book`. The triggers set `constraint` explicitly so `common/pgErrors.ts` needs no change in shape. `*.db.test.ts` is where each is proved reachable.
5. **`applyPlan` statement order.** Clear the member's scoring rows, clear the freebie, set the new freebie, then insert scoring tags — last. Clearing the freebie after an insert trips the cap trigger on whatever the previous plan had over cap. The same order satisfies `readings_one_freebie_idx`. Iterate the plan's readings in a consistent order: the cap trigger takes `for update` per reading, so two concurrent `applyPlan` calls deadlock otherwise.
6. **`present.ts`.** `commitment` from the two set sizes; `tagBudget` as `isFreebie ? eligible.length : min(tagCap, eligible.length)`. Both are derived per read and stored nowhere.
7. **`handler.ts`.** One handler per store method. Each keeps `requireWritableChallenge` (`reading.write.own` + `statusAllows('readingWrite')`), `requireEditableReading` (rank comparison, rule 18 — the prototype has no admin path and proves nothing here), and its `logEvent`/`reportWriteFailure` pair. `create` takes only `bookId`. `validateReadingTags` loses the cap branch.
8. **`scoring/present.ts`.** `toScoringInputs` filters `scoringTagIds.length > 0`. A reading with no scoring tags is not a book the score counts. This changes `totalBooks` for any existing reading that has no tags — confirm there are none in prod before shipping it.
9. **`library/handler.ts` and `readings.leaderboard`.** Project scoring tags only. `LibraryReader.tagIds` currently carries whatever a reading holds; under two sets that would publish a member's private deliberation.
10. **`workspace/` and `optimizer/`.** The prototype's `workspace.ts` is a service layer with no counterpart here: it splits into `workspace/handler.ts` (both tag sets, freebie, score) and `optimizer/handler.ts` (`recommend`, writing nothing; `applyPlan`). Inject the planner, defaulting to `optimizeTagPlanExactly`. `recommend` reads the chosen freebie back out of the plan — the planner signals it by assigning exactly one reading more than `tagCap`.
11. **`index.ts` and the client.** Retire the five TBR callables, drop the V2 suffixes, add the new ones. Delete `functions/src/tbr/` and `app/web/src/data/tbr.ts`.
12. **`readings_one_per_book`.** Written here, applied after the deploy — decision 7. Step 4 has already mapped it, so by the time it exists the live code reports it as a `DomainError`.
13. **`drop_tbr`**, once the backfill is verified in prod.

## Deploy sequence

Steps 2-13 all merge to `main` without changing anything a member sees. The
order that matters is the dispatch order, per environment, staging before prod:

1. **`Migrate <env>`** — applies `backfill_reading_tag_sets`. The old code is still live and does not read the new tables, so nothing changes.
2. **`Deploy <env>`** — ships steps 3-11 together. This is the cut: reads move to the two tag sets, the TBR callables go, the V2 suffixes go.
3. **`Migrate <env>`** — applies `readings_one_per_book`, now that the code mapping it is live.
4. **`Migrate <env>`** — applies `drop_tbr`, once the data is verified.

The write window is between 1 and 2: `tbr.create` and `reading.create` are
still serving the old tables. Re-run the backfill at the top of 3 to sweep it —
decision 8 is what makes that safe. Keep the gap short.

## Validation

- `pnpm run test:db` after steps 1, 2, 4, 12 and 13 — it is the only thing that exercises a constraint or a trigger.
- Run `backfill_reading_tag_sets` twice against `test_db` and assert the second run changes nothing and raises nothing. This is the decision 8 trigger interaction, and the deploy sequence depends on it.
- A db test per invariant, each asserting the mapped `DomainError` and not just a throw: scoring a non-eligible tag; dropping an eligible tag under a scoring one; a cap-exceeding add; clearing the freebie off an over-cap reading; two readings for one book; a tag from another challenge.
- Concurrency: two overlapping transactions each adding a scoring tag at `cap - 1`, asserting one commits and one is rejected. This is the test that justifies the trigger over a handler check — without `for update` it fails.
- Handler tests use the existing fake-repository pattern, whose methods reject unless overridden.
- `pnpm run format`, then `pnpm run verify`.
