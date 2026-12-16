# Unified reading model — implementation plan

Delivers `docs/reading-model-intent.md` against `functions/`. Delete this file when the work ships; `prototype/reading-api/` goes with it.

Status: steps 1-7 done. Step 8 remains, and must not merge before the backfill is verified in prod: `Migrate <env>` applies every pending migration, so merging `drop_tbr` early means the next dispatch drops the tables in the same run that adds the constraint.

Writing a migration and applying it are separate here. The ordered steps are the writing order; `Migrate <env>` and `Deploy <env>` are `workflow_dispatch`, so `main` can carry every merged PR while production runs the old code. Application order is in **Deploy sequence**.

## Objective

Collapse `readings` and `tbr_entries` into one entity whose tags carry a scoring flag, and wire the tag-plan optimizer to it. No status column: `commitment` is derived on read from how many of a reading's tags score.

## Decisions

1. **One table, not two.** `reading_tags.is_scoring` replaces the `reading_eligible_tags`/`reading_scoring_tags` pair `0011` created. Scoring tags are a subset of eligible tags by construction — the same row — so the rule needs no composite foreign key, no carried `challenge_id`, and no enforcement. Two tables also forced a delete-then-insert for every selection change, where one table is an `update`.
2. **The tag cap lives in the database.** Each tag edit is its own request, so a handler-side count is racy. The trigger takes `for update` on the `readings` row, which is what serializes two concurrent selections; a bare count under MVCC does not.
3. **`read_at` is nullable and keeps its meaning.** A library entry has no read date. Ordering is `read_at desc nulls last`, so claims stay newest-first and library entries sort last. Not a scoring input.
4. **A reading with no scoring tags is legal.** It is a candidate, which is what a TBR entry already was. `toScoringInputs` filters it out; nothing in the schema treats it specially.
5. **The backfill assumes clean data.** Verified against staging and prod on 2026-12-15: no duplicate readings for one book, no TBR entry colliding with a reading for the same book, no non-freebie reading over its challenge's `tag_cap`. No pre-flight query. If any becomes false the backfill aborts and rolls back whole — a failed migration, not damaged data.
6. **The backfill is written early and applied late.** Applied immediately before the deploy that reads the new shape, because `tbr_entries` rows are not readings until it runs.
7. **`readings_one_per_book` is its own migration, applied after that deploy.** It is the one constraint already-deployed code can violate, and an unmapped constraint reaches a member as a 500.
8. **The V2 suffixes come off in the same cut.** These callables break anyway.

## Files to change

| Path                                               | Change                                  |
| -------------------------------------------------- | --------------------------------------- |
| `db/migrations/20261215223539_*.sql`               | Done: `is_scoring`, triggers, drops     |
| `20261216180153_backfill_tbr_into_readings.sql`    | Done: TBR move, re-runnable             |
| `db/migrations/<ts>_readings_one_per_book.sql`     | Unique constraint, applied after deploy |
| `db/migrations/<ts>_drop_tbr.sql`                  | Drops `tbr_entry_tags`, `tbr_entries`   |
| `functions/src/readings/store.ts`                  | Done: two tag fields, eight methods     |
| `functions/src/readings/present.ts`                | Done: `commitment`, `tagBudget`         |
| `functions/src/readings/handler.ts`                | Done: per-tag-set operations            |
| `functions/src/readings/validate.ts`               | Done: cap check gone, distinct stays    |
| `functions/src/workspace/`                         | Done: the private member view           |
| `functions/src/optimizer/`                         | Done: `recommend` and `apply`           |
| `functions/src/challenges/access.ts`               | Done: the shared reading-write gate     |
| `functions/src/scoring/present.ts`                 | Done: candidates filtered out           |
| `functions/src/library/handler.ts`                 | Done: scoring tags only                 |
| `functions/src/index.ts`                           | Done: 5 TBR callables gone, V2 dropped  |
| `functions/src/tbr/`                               | Done: deleted                           |
| `app/web/src/data/{readings,tbr,library,score}.ts` | Client contract                         |

`common/limits.ts` keeps `MAX_READINGS_PER_USER` at 500; `MAX_TBR_PER_USER` went with `tbr/`.

## Migration SQL

New files are `YYYYMMDDHHMMSS_<name>.sql` from `pnpm run db:new <name>`, which assigns the timestamp. No `NNNN_` prefix: added after a timestamp it sorts lower and fails `--strict`. Each starts `set lock_timeout = '5s'`.

`20261215223539_reading_tags_scoring_flag.sql` is written — read it rather than a copy here.

### backfill_tbr_into_readings

Three statements, each a no-op on a second run. No trigger fires: `is_scoring` is false on every row it writes, and both cap triggers carry `when (new.is_scoring)`.

```sql
insert into readings (id, challenge_id, user_id, book_id, notes, read_at, created_at, updated_at)
select e.id, e.challenge_id, e.user_id, e.book_id, e.notes, null, e.added_at, e.updated_at
  from tbr_entries e
 where not exists (
   select 1 from readings r
    where r.challenge_id = e.challenge_id
      and r.user_id = e.user_id
      and r.book_id = e.book_id
 );

insert into reading_tags (reading_id, tag_id, challenge_id, is_scoring)
select r.id, t.tag_id, t.challenge_id, false
  from tbr_entry_tags t
  join tbr_entries e on e.id = t.tbr_entry_id
  join readings r
    on r.challenge_id = e.challenge_id
   and r.user_id = e.user_id
   and r.book_id = e.book_id
    on conflict (reading_id, tag_id) do nothing;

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

The entry's id carries over, as `tbr.promote` already does, so a client holding one still resolves it. The tag join is on the book rather than the id, which covers both a moved entry and one whose book was already logged. On a re-run the notes statement keeps the reading's notes and discards the entry's — the one lossy case.

`-- migrate:down` is empty: nothing distinguishes a row this wrote from one the application wrote afterwards.

### readings_one_per_book

```sql
alter table readings
  add constraint readings_one_per_book unique (challenge_id, user_id, book_id);
```

### drop_tbr

`drop table tbr_entry_tags;` then `drop table tbr_entries;`. `reading_tags` survives — it is the permanent table.

## Ordered steps

1. **0011.** Applied, then superseded by step 2.
2. **`reading_tags_scoring_flag`.** Done. `is_scoring`, the two cap triggers, the freebie function rewritten, `0011`'s tables and function dropped.
3. **The tag-shape cut.** One PR, because `Reading.tagIds` cannot be renamed in isolation: `present.ts`, `handler.ts`, `scoring/present.ts`, `library/handler.ts` and the client's zod schemas all read it, and a server that stops sending `tagIds` fails the client's parse even though both compile. Contents:
   - **`store.ts`.** `tagIds` → `eligibleTagIds` + `scoringTagIds`, both from one left join with a second `filter (where t.is_scoring)` aggregate. Add `addEligibleTag`, `removeEligibleTag`, `replaceEligibleTags`, `addScoringTag`, `removeScoringTag`, `replaceScoringTags`, `moveFreebie`, `applyPlan`; drop `update`. Each returns the updated `Reading`, read in the same transaction. Scope on `challenge_id` + `reading_id`: ownership and rank stay in `requireEditableReading`. `create` keeps `isFreebie` and writes its tags with `is_scoring = false`. `remove` deletes `reading_tags` then `readings`.
   - **`WRITE_ERRORS`.** Map `reading_tags_cap`, `readings_freebie_cap`, `readings_one_per_book`, and `reading_tags_reading_id_challenge_id_fkey` to `not-found` so a write against a reading in another challenge reads as missing. Removing an eligible tag that scores needs no mapping: one table means the delete takes the selection with it, where two tables refused. Nothing enforces that any more, so no test asserts it.
   - **`present.ts`.** `commitment` from how many tags score; `tagBudget` as `isFreebie ? eligible.length : min(tagCap, eligible.length)`. Derived per read, stored nowhere.
   - **`handler.ts`.** One handler per store method, each keeping `requireWritableChallenge`, `requireEditableReading` (rule 18) and its `logEvent`/`reportWriteFailure` pair. `validateReadingTags` loses the cap branch.
   - **`scoring/present.ts` and `library/handler.ts`.** Filter readings with no scoring tags out of `toScoringInputs`; project scoring tags only into `LibraryReader` and `readings.leaderboard`. Confirm no untagged readings exist in prod first — `totalBooks` changes for them.
   - **`index.ts`.** Register a callable per new handler and drop `updateReadingV2`, whose handler is gone. New names carry no suffix — only the four surviving V2 callables do, until step 6.
   - **The client.** `app/web/src/data/readings.ts`, `types/schemas.ts`, `testing/fixtures.ts`.
4. **`backfill_tbr_into_readings`.** Done, carrying no DDL: `0011` already made `read_at` nullable and added `readings.notes`.
5. **`workspace/` and `optimizer/`.** Done, as `getWorkspace`, `recommendTagPlan` and `applyTagPlan`.
   - **`workspace/`.** `get` returns the caller's own readings with both tag sets, the vocabulary, `tagCap`, the freebie and the score. No `userId` parameter: the eligible set is private, and `readings.list` stays the view of someone else's collection.
   - **`optimizer/`.** `recommend` writes nothing and returns the plan beside the current score; `apply` writes it through `readings.applyPlan` and returns the resulting workspace. The planner is injected, defaulting to `optimizeTagPlanExactly`. The freebie is read out of the plan — the planner signals it by assigning one reading more than `tagCap`. An empty vocabulary or no eligible tag anywhere returns an empty plan rather than reaching the planner, whose bounds call both corrupt.
   - **The gate.** `requireWritableChallenge` moved from `readings/handler.ts` to `challenges/access.ts`, so both modules answer a frozen challenge identically.
   - **Ownership.** A plan covers the caller's own readings only; an id outside them is `not-found`. `store.applyPlan` scopes its tag writes on the reading, not the user, so this is the check that keeps one member out of another's selections.
6. **`index.ts` and the TBR retirement.** Done. The five TBR callables are gone with `functions/src/tbr/` and `MAX_TBR_PER_USER`, and every surviving callable lost its `V2` suffix. On the client: `data/tbr.ts`, `hooks/useTBR.ts` and `pages/ReadingListPage.tsx` deleted, the nav entry removed, and `/c/:id/reading-list` redirects to the member's books so a bookmark does not 404. The workspace UI that replaces the page is its own change.
7. **`readings_one_per_book`.** Done, as `20261216194648_merge_stragglers_and_one_per_book.sql`, which repeats the backfill before adding the constraint, in one transaction. The repeat is how the cut's write window is collected: dbmate will not re-run `20261216180153`, and nothing in `scripts/` reaches a remote. `backfillTbr.db.test.ts` asserts the two files carry the same three statements.
8. **`drop_tbr`**, once the backfill is verified in prod.

## Deploy sequence

Steps 3-8 merge to `main` without changing what a member sees. The order that matters is the dispatch order, staging before prod:

1. **`Migrate <env>`** — the scoring flag and the TBR backfill.
2. **`Deploy <env>`** — steps 3, 5 and 6 together. This is the cut.
3. **`Migrate <env>`** — the straggler merge and `readings_one_per_book`, now that the code mapping it is live. No separate backfill re-run: the migration carries it.
4. **`Migrate <env>`** — `drop_tbr`, once the data is verified. It stays unmerged until then: a dispatch applies every pending migration, so an early merge would drop the tables in the same run as 3.

**Dispatch 1 and 2 back to back.** The window between them is not merely stale, it is broken, because the backfill lands before the code that replaces the callables reading it:

- `tbr.promote` fails outright. It inserts a reading carrying the entry's id, which the backfill has already inserted, so it violates `readings_pkey` — unmapped in the TBR store's `WRITE_ERRORS`, so a member sees the generic failure.
- `tbr.remove` does not stick. The entry goes; the backfilled reading stays, and the book reappears as a library entry.
- `tbr.create` is the benign one. Step 3's migration repeats the backfill to collect whatever it wrote.

Accepted rather than fixed: making `promote` treat an existing reading for its id as `alreadyLogged` would close the window, in code step 6 deletes. A short gap is cheaper than that change.

## Validation

- `pnpm run test:db` after steps 2, 3, 4, 7 and 8 — the only thing that exercises a trigger. An edited migration needs `docker compose down -v` first.
- `pnpm run db:dump` with every migration, committed in the same change. CI's `test_db` job dumps and fails on any diff against `db/schema.sql` (#204), so a migration without its dump is a red build, not a stale file.
- Run `backfill_tbr_into_readings` twice and assert the second run changes nothing. `functions/src/db/backfillTbr.db.test.ts` runs the migration file itself rather than a copy.
- A db test per invariant, asserting the mapped `DomainError` and not just a throw: selecting a tag past the cap; the same on a freebie reading, which succeeds; clearing the freebie off an over-cap reading; two readings for one book; a tag from another challenge.
- Concurrency: two overlapping transactions each selecting a tag at `cap - 1`, asserting one commits and one is rejected. Without `for update` it fails.
- Handler tests use the existing fake-repository pattern, whose methods reject unless overridden.
- `pnpm run format`, then `pnpm run verify`.
