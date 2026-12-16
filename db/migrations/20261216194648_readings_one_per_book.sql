-- migrate:up
set lock_timeout = '5s';

-- A book counts once toward a member's score, so one reading per member per
-- book per challenge. Applied after the deploy that maps it: already-deployed
-- code can violate this, and an unmapped constraint reaches a member as a 500.
--
-- The backfill is what makes it satisfiable: a TBR entry and a reading for the
-- same book were two rows, and merging them is the point of the migration
-- before this one. Re-run that backfill before applying this.
alter table readings
  add constraint readings_one_per_book unique (challenge_id, user_id, book_id);

-- migrate:down
alter table readings drop constraint readings_one_per_book;
