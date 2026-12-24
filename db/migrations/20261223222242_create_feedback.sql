-- migrate:up
create table feedback (
  id uuid primary key default gen_random_uuid(),
  user_id text not null references users (id) on delete restrict,
  type text not null check (type in ('bug', 'feature')),
  title text not null check (length(btrim(title)) between 1 and 200),
  description text not null check (length(btrim(description)) between 1 and 2000),
  created_at timestamptz not null default now()
);

create index feedback_user_created_idx on feedback (user_id, created_at);

-- migrate:down
drop table feedback;
