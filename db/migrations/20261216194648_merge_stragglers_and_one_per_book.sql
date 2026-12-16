-- migrate:up
set lock_timeout = '5s';

-- The backfill again, then the constraint it makes satisfiable, in one
-- transaction.
--
-- `20261216180153` ran before the deploy that retired the TBR callables, so
-- `tbr.create` kept writing entries in between. Each is still a second row for
-- a book this constraint allows only once. dbmate records a version and will
-- not re-run that file, and nothing in `scripts/` reaches a remote, so the
-- re-run is repeated here rather than dispatched separately. Each statement is
-- a no-op when the window produced nothing.
--
-- Being one transaction is the point: if the merge cannot satisfy the
-- constraint, the constraint is not added and the merge is undone with it.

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

-- A book counts once toward a member's score, so one reading per member per
-- book per challenge. Applied after the deploy that maps it: already-deployed
-- code can violate this, and an unmapped constraint reaches a member as a 500.
alter table readings
  add constraint readings_one_per_book unique (challenge_id, user_id, book_id);

-- migrate:down
-- Only the constraint comes off. Nothing distinguishes a reading this merged
-- from one the application wrote.
alter table readings drop constraint readings_one_per_book;
