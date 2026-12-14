# Plan: run remote migrations from CI

Shipped. Staging and prod are both at `0011`, applied by `Migrate staging` and
`Migrate prod`. Nothing migrates from a laptop. What is left is one PR check and
the follow-ups below.

## Constraints

- **Versioning is dbmate's.** Every migration from `0012` on is
  `YYYYMMDDHHMMSS_<name>.sql` from `pnpm run db:new`. `0001`-`0011` keep their
  `NNNN_` names; no new file uses that prefix, because a `NNNN_` file added
  after a timestamp sorts lower and fails `--strict`.
- **Migrations and staging deploys are `workflow_dispatch` only.** A push must
  never apply DDL; an absent trigger cannot misfire the way an `if:` guard can.
  Deploys dispatch too, so migrate-then-deploy ordering is chosen by hand.
- **Nothing checks that CI passed on the dispatched commit.** Cross-workflow
  `needs:` does not exist. The environments' branch policies admit only `main`.
- **`MIGRATION_DATABASE_URL` names Neon's direct host.** The `-pooler` endpoint
  is PgBouncer in transaction mode and cannot hold `--migration-lock`.
- **Firebase web config is held as environment variables, not secrets.** It
  ships inside the client bundle, so it is not confidential, and a variable
  reads back in the log. Names carry no environment suffix, so one workflow body
  serves both environments.
- **Each WIF attribute condition requires the repository and a matching
  `environment` claim.** A job that omits `environment:` cannot reach Google.
  Main-only comes from the environments' branch policies, not from WIF.
- **Each environment has its own WIF provider and service account**, in
  `bookbingo-staging` and `bookbingo-3fdb1`. Sharing one would make a
  staging-scoped token a path to prod.
- **Neon point-in-time restore is the only rollback path.** `0001`-`0010` have
  empty `-- migrate:down` sections.

Never echo a database URL in a workflow step.

## Remaining step

Add a PR check that fails when a merged migration changes:
`git diff --name-only --diff-filter=MRD origin/main...HEAD -- db/migrations/`
must be empty. Needs `fetch-depth: 0`, since a shallow clone has no merge base.
This replaces the content comparison the retired runner did with `checksum`,
which dbmate does not record — it stores only `version`, so an edit to an
applied migration is otherwise undetectable.

Delete this file once that check ships; the constraints above belong in
`CLAUDE.md`.

## Risks

- Staging drifts behind `main` silently; no indicator shows a deploy is owed.
  Expand/contract is what keeps a merge from breaking staging.
- `Deploy prod` must follow `Migrate prod`; nothing enforces the order. No
  script deploys from a laptop any more.

## Follow-ups

- `db/schema.sql` and its drift check. Deferred: a regenerate-or-fail step on
  every migration PR, for a reviewer benefit of one.
- A restricted `bookbingo_app` role, replacing the Neon owner role at runtime.
- Narrow the deployers' `secretmanager.admin`, which can read secret values.
- Per-PR Neon branches for migration rehearsal.
