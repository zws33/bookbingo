# Plan: run remote migrations from CI

dbmate replaced the hand-rolled runner (`db/migrations/`, `pnpm run test:db`, CI's
`test_db` job). What remains is applying migrations to staging and prod from
GitHub Actions instead of a laptop, before the functions that depend on them
deploy.

## Open decisions

1. **Version naming from `0012` on.** `dbmate new` generates
   `YYYYMMDDHHMMSS_<name>.sql`, which sorts after `0011` both numerically and as
   a string. Once one timestamp lands, a new `NNNN_` file sorts lower and fails
   `--strict`. The alternative is hand-numbered files and no `dbmate new`.
   Decide before step 1.
2. **`pg_dump` version for `db/schema.sql`.** Generate it from `test_db`, not
   Neon, so it stays deterministic. `pg_dump` must be at least the server major
   (18 locally); CI either installs `postgresql-client-18` from PGDG or runs
   `pg_dump` inside the service container. Remote runs pass `--no-dump-schema`.

## Files to change

- `.github/workflows/ci.yml` — immutability check, schema-drift check,
  `migrate_staging`
- a new prod workflow (`workflow_dispatch`)
- `db/schema.sql` — new, committed

## Ordered steps

1. Add a PR check that fails when a migration file changes:
   `git diff --name-only --diff-filter=MRD origin/main...HEAD -- db/migrations/`
   must be empty.
2. Add a schema-drift check: after migrating, dump and
   `git diff --exit-code db/schema.sql`.
3. Create GitHub environment `staging`, restricted to `main`, with secret
   `MIGRATION_DATABASE_URL` (Neon staging, direct host).
4. Add job `migrate_staging`: `needs: [verify, test, test_db]`, the same `if:` as
   `deploy_functions_staging`, `environment: staging`,
   `concurrency: { group: neon-staging, cancel-in-progress: false }`, running
   `pnpm exec dbmate -e MIGRATION_DATABASE_URL --no-dump-schema --migration-lock migrate --strict`.
   Make `deploy_functions_staging` depend on it.
5. Confirm Neon point-in-time restore on the prod project and note its retention
   window.
6. Create GitHub environment `production`: required reviewer, restricted to
   `main`, same secret pointing at Neon prod's direct host.
7. Add a `migrate_prod` workflow with `concurrency: neon-prod`, running
   `dbmate status` before the same `migrate` command. Run it for `0011` first —
   that is the step that adopts dbmate on prod.

Never echo a database URL in a workflow step.

## Validation

- A throwaway PR editing `0002_books.sql` fails; one adding a new file passes.
- A no-op migration (`select 1;`) merged to main writes its `schema_migrations`
  row on staging before functions deploy.
- `dbmate status` against prod, from the workflow, shows nothing pending, and
  prod functions pass a smoke check.

## Risks

- Staging and prod are still at `0009`. `0010_adopt_dbmate.sql` relaxes
  `schema_migrations.name` and `.checksum` to nullable and must sort before
  anything dbmate applies there.
- Neon's Postgres major version is not recorded in the repo. Confirm it before
  fixing a `pg_dump` version.
- After step 7, prod migrations never run from a laptop, but
  `pnpm run deploy:all:prod` stays manual and must follow `migrate_prod`.

## Out of scope

- Moving the prod app deploy into CI.
- Per-PR Neon branches for migration rehearsal.
- Separate Neon migration and app roles.
