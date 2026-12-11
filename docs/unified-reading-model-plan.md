# Unified reading model — implementation plan

Delivers `docs/reading-model-intent.md` against `functions/`, using `prototype/reading-api/` as the reference implementation. Delete this file when the work ships; `prototype/` goes with it.

Status: not started. The optimizer it feeds is already in `functions/src/domain/` and still unwired (`docs/scoring-optimizer-plan.md`).

## Objective

Collapse `readings` and `tbr_entries` into one entity carrying two tag sets — eligible and scoring, scoring ⊆ eligible — and wire the tag-plan optimizer to it. No status column: `commitment` is derived from the two sets on read.

Nothing ports from the prototype's `src/domain/`: those four files are the same code as `functions/src/domain/` modulo import paths. `optimizerFlow.ts` exists only on our side and stays the default planner — at `R ≈ 20–60` it costs tens of milliseconds and is exact.

## Decisions

1. **The tag cap moves into the database.** Once each tag edit is its own request, a handler-side count is racy. The trigger takes `for update` on the `readings` row, which is what actually serializes two concurrent adds; a bare count under MVCC does not.
2. **`read_at` becomes nullable, keeps its meaning.** A library entry has no read date. Ordering becomes `read_at desc nulls last`, so claims stay newest-first and library entries sort last. Not a scoring input, before or after.
3. **`notes` moves to `readings`.** Dropping it would delete what a member typed.
4. **Backfill collisions are resolved by hand, not by the migration.** A member with both a TBR entry and a reading for one book has two sets of notes; concatenating them silently is worse than a pre-flight that refuses.
5. **The V2 suffixes come off in the same cut.** These callables break anyway.

## Files to change

| Path                                               | Change                                        |
| -------------------------------------------------- | --------------------------------------------- |
| `db/migrations/0010_reading_tag_sets.sql`          | New tables, triggers, `readings` columns      |
| `db/migrations/0011_unify_readings.sql`            | Backfill, uniqueness                          |
| `db/migrations/0012_drop_tbr.sql`                  | Drops, after 0011 is verified in prod         |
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
| `functions/src/tbr/`                               | Deleted at step 9                             |
| `app/web/src/data/{readings,tbr,library,score}.ts` | Client contract                               |

## Migration SQL

### 0010_reading_tag_sets.sql

```sql
-- The two tag sets, replacing the single `reading_tags` set and the parallel
-- `tbr_entry_tags`. Every invariant the application cannot be trusted to hold
-- is expressed here:
--
--   * scoring tags are a subset of eligible tags  -> composite FK
--   * a tag belongs to the reading's own challenge -> composite FK
--   * one freebie per member per challenge         -> readings_one_freebie_idx
--   * the tag cap, with the freebie exempt         -> triggers below

-- The tags this reading *could* claim. Member judgment, revised over time,
-- never derived from the book's metadata.
create table reading_eligible_tags (
  reading_id uuid not null,
  tag_id uuid not null,
  -- Carried so both foreign keys terminate on the same challenge, as in the
  -- `reading_tags` it replaces.
  challenge_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (reading_id, tag_id),
  -- The target of the subset foreign key in `reading_scoring_tags`.
  unique (reading_id, challenge_id, tag_id),
  foreign key (reading_id, challenge_id) references readings (id, challenge_id) on delete restrict,
  foreign key (tag_id, challenge_id) references tags (id, challenge_id) on delete restrict
);

create index reading_eligible_tags_tag_idx on reading_eligible_tags (tag_id);

-- The subset selected to count. The foreign key *is* the subset invariant:
-- there is no way to insert a scoring tag that is not already eligible, and
-- dropping an eligible tag that is being scored is refused rather than
-- silently unselecting it.
create table reading_scoring_tags (
  reading_id uuid not null,
  tag_id uuid not null,
  challenge_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (reading_id, tag_id),
  foreign key (reading_id, challenge_id, tag_id)
    references reading_eligible_tags (reading_id, challenge_id, tag_id) on delete restrict
);

create index reading_scoring_tags_tag_idx on reading_scoring_tags (tag_id);

-- A library entry has no read date, so the column loses `not null` and its
-- default: a new reading starts at the bottom of the commitment gradient.
alter table readings alter column read_at drop not null;
alter table readings alter column read_at drop default;

-- `notes` arrives with the TBR entries that merge into this table.
alter table readings add column notes text check (length(notes) <= 2000);

-- `nulls last` so claims stay newest-first and library entries sort after
-- them; the old index put nulls first under `desc`.
drop index readings_challenge_user_read_at_idx;
create index readings_challenge_user_read_at_idx
  on readings (challenge_id, user_id, read_at desc nulls last, created_at desc);

-- The cap counts scoring tags only and exempts the freebie. `for update` is
-- load-bearing: without the row lock two concurrent inserts each see
-- `held = cap - 1` under MVCC and both succeed.
create function reading_scoring_tags_respect_cap() returns trigger as $$
declare
  cap integer;
  held integer;
begin
  -- Null for a freebie reading: that null is the exemption. A missing reading
  -- is unreachable here, the eligible-tags foreign key having already resolved.
  select c.tag_cap into cap
    from readings r
    join challenges c on c.id = r.challenge_id
   where r.id = new.reading_id and not r.is_freebie
     for update of r;

  if cap is null then
    return new;
  end if;

  select count(*) into held
    from reading_scoring_tags where reading_id = new.reading_id;

  if held >= cap then
    raise exception 'scoring tags exceed the challenge tag cap'
      using errcode = '23514', constraint = 'reading_scoring_tags_cap';
  end if;

  return new;
end;
$$ language plpgsql;

create trigger reading_scoring_tags_cap
  before insert on reading_scoring_tags
  for each row execute function reading_scoring_tags_respect_cap();

-- Taking the freebie off a reading that is over the cap would leave the cap
-- violated, so it is refused; the member deselects first.
create function readings_clearing_freebie_respects_cap() returns trigger as $$
begin
  if old.is_freebie and not new.is_freebie
     and (select count(*) from reading_scoring_tags where reading_id = old.id)
         > (select tag_cap from challenges where id = old.challenge_id)
  then
    raise exception 'reading is over the tag cap without its freebie'
      using errcode = '23514', constraint = 'readings_freebie_cap';
  end if;
  return new;
end;
$$ language plpgsql;

create trigger readings_freebie_cap
  before update of is_freebie on readings
  for each row execute function readings_clearing_freebie_respects_cap();
```

### Pre-flight for 0011

Both must return zero rows. `migrate.ts` wraps each migration in begin/commit, so a failed 0011 rolls back whole — but it will keep failing until these are resolved by hand.

```sql
-- Duplicate readings for one book. Nothing prevents these today.
select challenge_id, user_id, book_id, count(*)
  from readings group by 1, 2, 3 having count(*) > 1;

-- A TBR entry whose book the member already has a reading for, where both
-- carry notes. Merging them is a judgment call, not a migration's.
select e.id as tbr_id, r.id as reading_id, e.notes, r.notes
  from tbr_entries e
  join readings r
    on r.challenge_id = e.challenge_id
   and r.user_id = e.user_id
   and r.book_id = e.book_id
 where e.notes is not null and r.notes is not null;
```

### 0011_unify_readings.sql

```sql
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

-- Notes from a collided entry, where the surviving reading had none. The
-- pre-flight has already established that no pair carries two.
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
-- to land first.
alter table readings
  add constraint readings_one_per_book unique (challenge_id, user_id, book_id);
```

### 0012_drop_tbr.sql

Separate and applied only once 0011 is verified against prod data: these drops are not recoverable from the schema.

```sql
drop table tbr_entry_tags;
drop table tbr_entries;
drop table reading_tags;
```

## Ordered steps

1. **0010.** Apply and run `pnpm run test:db`. The new tables are unreferenced, so nothing else moves yet.
2. **`store.ts`.** `Reading.tagIds` → `eligibleTagIds` + `scoringTagIds`. `SELECT_READINGS` cannot add a second left join — two joins to two tag tables multiply rows; use subquery aggregates. Add `addEligibleTag`, `removeEligibleTag`, `replaceEligibleTags`, `addScoringTag`, `removeScoringTag`, `replaceScoringTags`, `moveFreebie`, `applyPlan`; drop `update`. `remove` grows to three ordered deletes: scoring, eligible, reading.
3. **`WRITE_ERRORS`.** Map `reading_scoring_tags_reading_id_challenge_id_tag_id_fkey` (not eligible), `reading_scoring_tags_cap`, `readings_freebie_cap`, `readings_one_per_book`. The triggers set `constraint` explicitly so `common/pgErrors.ts` needs no change in shape. `*.db.test.ts` is where each is proved reachable.
4. **`applyPlan` statement order.** Clear the member's scoring rows, clear the freebie, set the new freebie, then insert scoring tags — last. Clearing the freebie after an insert trips the cap trigger on whatever the previous plan had over cap.
5. **`present.ts`.** `commitment` from the two set sizes; `tagBudget` as `isFreebie ? eligible.length : min(tagCap, eligible.length)`. Both are derived per read and stored nowhere.
6. **`handler.ts`.** One handler per store method. Each keeps `requireWritableChallenge` (`reading.write.own` + `statusAllows('readingWrite')`), `requireEditableReading` (rank comparison, rule 18 — the prototype has no admin path and proves nothing here), and its `logEvent`/`reportWriteFailure` pair. `create` takes only `bookId`. `validateReadingTags` loses the cap branch.
7. **`scoring/present.ts`.** `toScoringInputs` filters `scoringTagIds.length > 0`. A reading with no scoring tags is not a book the score counts.
8. **`library/handler.ts` and `readings.leaderboard`.** Project scoring tags only. `LibraryReader.tagIds` currently carries whatever a reading holds; under two sets that would publish a member's private deliberation.
9. **`workspace/` and `optimizer/`.** The prototype's `workspace.ts` is a service layer with no counterpart here: it splits into `workspace/handler.ts` (both tag sets, freebie, score) and `optimizer/handler.ts` (`recommend`, writing nothing; `applyPlan`). Inject the planner, defaulting to `optimizeTagPlanExactly`. `recommend` reads the chosen freebie back out of the plan — the planner signals it by assigning exactly one reading more than `tagCap`.
10. **`index.ts` and the client.** Retire the five TBR callables, drop the V2 suffixes, add the new ones. Delete `functions/src/tbr/` and `app/web/src/data/tbr.ts`.
11. **0011**, after the pre-flight returns clean on prod.
12. **0012**, once 0011 is verified there.

## Validation

- `pnpm run test:db` after steps 1, 3 and 11 — it is the only thing that exercises a constraint or a trigger.
- A db test per invariant, each asserting the mapped `DomainError` and not just a throw: scoring a non-eligible tag; dropping an eligible tag under a scoring one; a cap-exceeding add; clearing the freebie off an over-cap reading; two readings for one book; a tag from another challenge.
- Concurrency: two overlapping transactions each adding a scoring tag at `cap - 1`, asserting one commits and one is rejected. This is the test that justifies the trigger over a handler check — without `for update` it fails.
- Handler tests use the existing fake-repository pattern, whose methods reject unless overridden.
- `pnpm run format`, then `pnpm run verify`.

## Risks

- **0012 is irreversible and the backfill is the only thing standing between it and data loss.** Three migrations rather than one, with 0011 verified in prod before 0012 is written to, is the whole mitigation.
- **The `for update` row lock serializes every scoring-tag insert on one reading.** Correct, and the point, but it makes the trigger the contention path for a member clicking quickly. `applyPlan` takes the same lock per reading inside one transaction, so ordering its readings consistently matters if it is ever called concurrently with itself.
- **`totalBooks` changes for existing data.** A reading with no tags counts as a book today and stops counting after step 7. Readings created before the two sets existed all have tags, so this should affect nothing — confirm against prod before step 7 rather than assuming.
- **Eligible sets are new private data on a previously-public row.** Steps 7 and 8 are where it leaks if missed, and no constraint catches it; the projection is only enforced by the tests that assert it.
- **`read_at desc nulls last` is a new ordering for an existing list.** Claims keep their order; library entries move to the end. Visible to members on day one.
- **The optimizer is still unwired until step 9**, so `optimizeTagPlanExactly` stays dead code through eight steps that could change what it needs.
