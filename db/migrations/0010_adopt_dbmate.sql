-- migrate:up
-- dbmate records only `version` in `schema_migrations`. Databases first
-- migrated by the retired `scripts/migrate` runner (staging, prod) carry
-- `name` and `checksum` as `not null`, which would reject dbmate's insert
-- for this very migration. dbmate runs this block and records the version in
-- one transaction, so the columns are relaxed before that insert.
--
-- A database built by dbmate from empty has neither column, so this is a no-op
-- there. `applied_at` keeps its default and the history of 0001-0009 stays.
--
-- This runs before 0011 for that reason: 0011 was unapplied everywhere when
-- dbmate landed, so the two were numbered to put the relaxation first.
do $$
begin
  if exists (
    select 1
      from information_schema.columns
     where table_schema = current_schema()
       and table_name = 'schema_migrations'
       and column_name = 'name'
  ) then
    alter table schema_migrations alter column name drop not null;
  end if;

  if exists (
    select 1
      from information_schema.columns
     where table_schema = current_schema()
       and table_name = 'schema_migrations'
       and column_name = 'checksum'
  ) then
    alter table schema_migrations alter column checksum drop not null;
  end if;
end
$$;

-- migrate:down
