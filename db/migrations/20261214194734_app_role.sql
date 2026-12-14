-- migrate:up
-- The role is created without a password because this file is committed. Each
-- environment grants `login password` and `connect` out of band; the database
-- name differs per environment, so `connect` cannot be granted here.
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'bookbingo_app') then
    create role bookbingo_app nologin;
  end if;
end
$$;

grant usage on schema public to bookbingo_app;

grant select, insert, update, delete on all tables in schema public
  to bookbingo_app;

revoke all on schema_migrations from bookbingo_app;

-- Default privileges attach to the role that creates the object, so this names
-- whoever runs migrations: `postgres` in test_db, Neon's owner role remotely.
-- Without it every later migration adds a table the app cannot read.
alter default privileges for role current_user in schema public
  grant select, insert, update, delete on tables to bookbingo_app;

-- migrate:down
alter default privileges for role current_user in schema public
  revoke select, insert, update, delete on tables from bookbingo_app;

revoke all on all tables in schema public from bookbingo_app;
revoke all on schema public from bookbingo_app;

drop role if exists bookbingo_app;
