-- migrate:up
set lock_timeout = '5s';

alter table reading_tags
  add column is_scoring boolean not null default false;

update reading_tags set is_scoring = true;

drop trigger reading_scoring_tags_cap_move on reading_scoring_tags;
drop trigger reading_scoring_tags_cap on reading_scoring_tags;
drop table reading_scoring_tags;
drop table reading_eligible_tags;
drop function reading_scoring_tags_respect_cap();

create function reading_tags_respect_cap() returns trigger
  language plpgsql
  set search_path = pg_catalog, public
as $$
declare
  cap integer;
  held integer;
begin
  -- `for update` serializes concurrent selections; without it both see
  -- `held = cap - 1` under read committed and both succeed.
  select c.tag_cap into cap
    from readings r
    join challenges c on c.id = r.challenge_id
   where r.id = new.reading_id and not r.is_freebie
     for update of r;

  if cap is null then
    return new;
  end if;

  select count(*) into held
    from reading_tags
   where reading_id = new.reading_id and is_scoring;

  if held >= cap then
    raise exception 'scoring tags exceed the challenge tag cap'
      using errcode = '23514', constraint = 'reading_tags_cap';
  end if;

  return new;
end;
$$;

create trigger reading_tags_cap
  before insert on reading_tags
  for each row when (new.is_scoring)
  execute function reading_tags_respect_cap();

-- `not old.is_scoring` keeps a rewrite of the current value from counting the
-- row itself and rejecting a selection on a reading at the cap.
create trigger reading_tags_cap_select
  before update of is_scoring on reading_tags
  for each row when (new.is_scoring and not old.is_scoring)
  execute function reading_tags_respect_cap();

create or replace function readings_clearing_freebie_respects_cap() returns trigger
  language plpgsql
  set search_path = pg_catalog, public
as $$
begin
  if old.is_freebie and not new.is_freebie
     and (select count(*) from reading_tags
           where reading_id = old.id and is_scoring)
         > (select tag_cap from challenges where id = old.challenge_id)
  then
    raise exception 'reading is over the tag cap without its freebie'
      using errcode = '23514', constraint = 'readings_freebie_cap';
  end if;
  return new;
end;
$$;

-- migrate:down
drop trigger reading_tags_cap_select on reading_tags;
drop trigger reading_tags_cap on reading_tags;
drop function reading_tags_respect_cap();

alter table reading_tags drop column is_scoring;

create table reading_eligible_tags (
  reading_id uuid not null,
  tag_id uuid not null,
  challenge_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (reading_id, tag_id),
  unique (reading_id, challenge_id, tag_id),
  foreign key (reading_id, challenge_id) references readings (id, challenge_id) on delete restrict,
  foreign key (tag_id, challenge_id) references tags (id, challenge_id) on delete restrict
);

create index reading_eligible_tags_tag_idx on reading_eligible_tags (tag_id);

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

create function reading_scoring_tags_respect_cap() returns trigger
  language plpgsql
  set search_path = pg_catalog, public
as $$
declare
  cap integer;
  held integer;
begin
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

create trigger reading_scoring_tags_cap_move
  before update of reading_id on reading_scoring_tags
  for each row when (new.reading_id is distinct from old.reading_id)
  execute function reading_scoring_tags_respect_cap();

create or replace function readings_clearing_freebie_respects_cap() returns trigger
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
