# Plan: run remote migrations from CI

Apply migrations to staging and prod from GitHub Actions instead of a laptop.
Staging and prod are at `0009`; `main` is at `0011`.

## Decided

- **Versioning is dbmate's.** Every migration from `0012` on is
  `YYYYMMDDHHMMSS_<name>.sql` from `pnpm run db:new`. `0001`-`0011` keep their
  `NNNN_` names; no new file uses that prefix, because a `NNNN_` file added
  after a timestamp sorts lower and fails `--strict`.
- **`db/schema.sql` is dumped by `pg_dump` 18, from `test_db`.** Neon runs
  PostgreSQL 18.7 and `docker-compose.yaml` pins `postgres:18-alpine`. Remote
  runs pass `--no-dump-schema`.
- **Migrations and staging deploys are `workflow_dispatch` only.** A push must
  never apply DDL; an absent trigger cannot misfire the way an `if:` guard can.
  Deploys moved to dispatch too, so migrate-then-deploy ordering is chosen by
  hand.
- **Nothing checks that CI passed on the dispatched commit.** Cross-workflow
  `needs:` does not exist. The environments' branch policies admit only `main`,
  which takes merged PRs.
- **Firebase web config is held as environment variables, not secrets.** It
  ships inside the client bundle, so it is not confidential, and a variable
  reads back in the log. Names carry no `_STAGING` suffix, so one workflow body
  serves both environments.
- **Prod needs its own WIF provider and service account** in `bookbingo-3fdb1`.
  Reusing staging's makes a staging-scoped token a path to prod.

Never echo a database URL in a workflow step.

## Done

- Environments `staging` (main only) and `production` (main only, required
  reviewer, `prevent_self_review: false`) hold `MIGRATION_DATABASE_URL` for
  Neon's direct host. The `-pooler` endpoint cannot hold `--migration-lock`.
- Neon point-in-time restore is confirmed on prod — the only rollback path,
  since `0001`-`0010` have empty `-- migrate:down` sections.
- Nine `staging` environment variables replace the repo-level `_STAGING` ones.
- WIF attribute condition requires repository, `refs/heads/main`, and an
  `environment` claim.
- `migrate-staging.yml`, `migrate-prod.yml`, `deploy-staging.yml` written;
  `ci.yml` reduced to `verify`, `test`, `test_db`.

## Remaining steps

1. Merge. `workflow_dispatch` needs the file on the default branch.
2. Dispatch **Migrate staging**. Applies `0010` then `0011`, rehearsing prod on
   a database that can be restored.
3. Verify: `status --strict` shows `0011`; log a reading with tags, which
   exercises `0011`'s triggers on `readings` and `reading_scoring_tags`.
4. Dispatch **Migrate prod**, approve the gate, verify the same way.
5. Delete the seven repo-level `_STAGING` entries and `ENABLE_STAGING_DEPLOY`
   once a dispatched deploy succeeds.
6. Add a PR check that fails when a merged migration changes:
   `git diff --name-only --diff-filter=MRD origin/main...HEAD -- db/migrations/`
   must be empty. Needs `fetch-depth: 0`. This replaces the content comparison
   the retired runner did with `checksum`, which dbmate does not.

## Risks

- Staging drifts behind `main` silently; no indicator shows a deploy is owed.
  Expand/contract is what keeps a merge from breaking staging.
- `pnpm run deploy:all:prod` stays manual and must follow `migrate_prod`.

## Follow-ups

- `db/schema.sql` and its drift check. Deferred: a regenerate-or-fail step on
  every migration PR, for a reviewer benefit of one.
- A restricted `bookbingo_app` role, replacing the Neon owner role at runtime.
- Prod deploys in CI, once prod WIF exists.
- Per-PR Neon branches for migration rehearsal.
