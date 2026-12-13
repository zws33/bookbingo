-- migrate:up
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

-- Both functions below pin `search_path`: an unqualified table name in a
-- trigger otherwise resolves against the calling session's path.
--
-- The cap counts scoring tags only and exempts the freebie. `for update` is
-- load-bearing: without the row lock two concurrent inserts each see
-- `held = cap - 1` under MVCC and both succeed. It holds only under read
-- committed, the default: a repeatable read snapshot cannot see the row the
-- lock waited for.
create function reading_scoring_tags_respect_cap() returns trigger
  language plpgsql
  set search_path = pg_catalog, public
as $$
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
$$;

create trigger reading_scoring_tags_cap
  before insert on reading_scoring_tags
  for each row execute function reading_scoring_tags_respect_cap();

-- A move is an insert as far as the cap is concerned: the row still counts
-- under the reading it is leaving, so the function needs no change. The `when`
-- clause is required rather than a shortcut, because `update of reading_id`
-- fires on any statement naming the column, and where the value is unchanged
-- the count includes the row being updated and rejects a tag swap on a reading
-- that is at the cap.
create trigger reading_scoring_tags_cap_move
  before update of reading_id on reading_scoring_tags
  for each row when (new.reading_id is distinct from old.reading_id)
  execute function reading_scoring_tags_respect_cap();

-- Taking the freebie off a reading that is over the cap would leave the cap
-- violated, so it is refused; the member deselects first.
create function readings_clearing_freebie_respects_cap() returns trigger
  language plpgsql
  set search_path = pg_catalog, public
as $$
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
$$;

create trigger readings_freebie_cap
  before update of is_freebie on readings
  for each row execute function readings_clearing_freebie_respects_cap();

-- migrate:down
-- For local iteration only. A reading created after this migration has no
-- `read_at`, so restoring `not null` would fail; the backfill to now() is
-- what makes the down block runnable rather than correct.
drop trigger readings_freebie_cap on readings;
drop function readings_clearing_freebie_respects_cap();
drop trigger reading_scoring_tags_cap_move on reading_scoring_tags;
drop trigger reading_scoring_tags_cap on reading_scoring_tags;
drop function reading_scoring_tags_respect_cap();

drop table reading_scoring_tags;
drop table reading_eligible_tags;

drop index readings_challenge_user_read_at_idx;
create index readings_challenge_user_read_at_idx
  on readings (challenge_id, user_id, read_at desc, created_at desc);

alter table readings drop column notes;
update readings set read_at = now() where read_at is null;
alter table readings alter column read_at set default now();
alter table readings alter column read_at set not null;
