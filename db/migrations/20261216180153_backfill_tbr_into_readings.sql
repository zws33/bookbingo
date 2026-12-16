-- migrate:up
set lock_timeout = '5s';

-- Each statement is a no-op on a second run, so the backfill can be re-run
-- immediately before the deploy that reads the new shape. No cap trigger
-- fires: every row it writes has `is_scoring = false`, and both triggers carry
-- `when (new.is_scoring)`.
insert into readings (id, challenge_id, user_id, book_id, notes, read_at, created_at, updated_at)
select e.id, e.challenge_id, e.user_id, e.book_id, e.notes, null, e.added_at, e.updated_at
  from tbr_entries e
 where not exists (
   select 1 from readings r
    where r.challenge_id = e.challenge_id
      and r.user_id = e.user_id
      and r.book_id = e.book_id
 );

-- Joined on the book rather than the entry id, which covers both a moved entry
-- and one whose book was already logged as a reading.
insert into reading_tags (reading_id, tag_id, challenge_id, is_scoring)
select r.id, t.tag_id, t.challenge_id, false
  from tbr_entry_tags t
  join tbr_entries e on e.id = t.tbr_entry_id
  join readings r
    on r.challenge_id = e.challenge_id
   and r.user_id = e.user_id
   and r.book_id = e.book_id
    on conflict (reading_id, tag_id) do nothing;

-- The collision case: the book was already a reading, so the entry's notes
-- have nowhere else to go. A re-run keeps the reading's notes and discards the
-- entry's, which is the one lossy path.
update readings r
   set notes = e.notes
  from tbr_entries e
 where e.challenge_id = r.challenge_id
   and e.user_id = r.user_id
   and e.book_id = r.book_id
   and r.id <> e.id
   and e.notes is not null
   and r.notes is null;

-- migrate:down
-- Empty: nothing distinguishes a row this wrote from one the application wrote
-- afterwards.
