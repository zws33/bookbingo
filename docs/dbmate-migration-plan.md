# Plan: replace `scripts/migrate` with dbmate

Status: Phases 1-2 implemented on `chore/add-dbmate`. Phases 3-5 outstanding.

## Goal

- Stop applying migrations to Neon by pasting a URL into a hand-run migration script on a laptop.
- Run staging and prod migrations from GitHub Actions, using credentials stored as GitHub environment secrets, before the functions that depend on them deploy.
- Use dbmate instead of maintaining the custom runner.

## Current state (from the repo)

| Area            | Today                                                                                                                                                                                                                     |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Migration files | `db/migrations/0001_users.sql` … `0011_reading_tag_sets.sql`. `0010_adopt_dbmate.sql` is the switch                                                                                                                       |
| Runner          | dbmate, from `db/migrations/`. The hand-rolled `scripts/migrate/` runner is deleted                                                                                                                                       |
| Tracking table  | `schema_migrations (version text pk, name text not null, checksum text not null, applied_at timestamptz default now())`                                                                                                   |
| Safety checks   | `migrate --strict` rejects a pending file below the highest applied version. No checksum check survives the switch. Targets are explicit: `-u` locally, `-e MIGRATION_DATABASE_URL` from CI; `DATABASE_URL` is never one  |
| Local DBs       | `docker-compose.yaml`: `test_db` (Postgres 18, port 5422), `dev_db` (Neon Local proxy of a Neon branch, port 5432)                                                                                                        |
| Env             | No env file. `DATABASE_URL` is a deploy-time secret; `test:db` sets `TEST_DATABASE_URL` itself                                                                                                                            |
| CI              | `.github/workflows/ci.yml`: `test_db` job runs `pnpm run test:db`, which starts the container itself. `deploy_functions_staging` → `deploy_staging` on main (WIF/OIDC to Google). No migrate job and no prod deploy in CI |
| Test harness    | `functions/src/testing/db.ts` truncates every `public` table except `schema_migrations`                                                                                                                                   |
| Prod deploy     | Manual: `pnpm run deploy:all:prod` from the laptop                                                                                                                                                                        |

## Why dbmate here

- Reads plain `.sql` files from `./db/migrations` by default, which is already the repo's layout.
- The version is "all leading numeric characters in the file name", so `0001`…`0009` map to the same versions the current `schema_migrations` already holds.
- Wraps each migration in a transaction, like the current runner. `transaction:false` per block is available for `CREATE INDEX CONCURRENTLY`.
- `-e <VAR>` reads the URL from a named variable, so the "never `DATABASE_URL`" rule can stay.
- `migrate --strict` keeps the out-of-order check. `--migration-lock` takes a Postgres session lock, and needs a direct (non-pooled) connection.
- Writes `db/schema.sql` after `migrate`/`rollback`, so PRs show schema diffs.

What we lose, and how to replace it:

| Lost                                            | Replacement                                                                                   |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Checksum check on applied files                 | CI step that fails if a PR modifies, renames, or deletes an existing file in `db/migrations/` |
| `--dry-run`                                     | `dbmate status` (lists pending). `status --exit-code` returns 1 when migrations are pending   |
| Password-safe target logging (`describeTarget`) | dbmate output doesn't print the URL. Never echo the URL in workflow steps                     |

## Target flow

```mermaid
flowchart LR
  A[Local: pnpm db:new<br/>write SQL] --> B[pnpm test:db<br/>dbmate migrate on test_db :5422]
  B --> C[Optional rehearsal<br/>dev_db = Neon Local branch]
  C --> D[PR: CI test_db job<br/>dbmate migrate --strict<br/>+ migrations-immutable check<br/>+ schema.sql check]
  D --> E[Merge to main]
  E --> F[migrate_staging<br/>env: staging<br/>direct Neon URL secret]
  F --> G[deploy_functions_staging] --> H[deploy_staging]
  E -.manual dispatch.-> I[migrate_prod<br/>env: production<br/>required reviewer]
  I --> J[deploy prod<br/>still manual for now]
```

## Design decisions

### 1. Keep `schema_migrations`, relax two columns

dbmate creates `schema_migrations (version varchar(255) primary key)` if it's missing, and inserts only `version`. The existing table has `name` and `checksum` as `not null`, so dbmate's insert would fail on staging and prod.

- Recommended: migration `0010_adopt_dbmate.sql` makes `name` and `checksum` nullable, guarded by a `DO` block that checks the columns exist. On fresh databases (test, CI) dbmate's table has no such columns, so the block does nothing.
  - dbmate runs the up SQL and records the version in the same transaction, so the `alter` happens before the insert. Verify this in the Phase 1 rehearsal.
  - Keeps `applied_at` and the history of `0001`…`0009`. Prod needs no manual seeding.
  - `functions/src/testing/db.ts` keeps working unchanged, because the table name stays the same.
- Alternative: `--migrations-table dbmate_migrations` plus a one-time copy of versions. This needs a manual step per environment and a harness change. Not recommended.

### 2. Add markers to `0001`…`0009`, and put the switch first

dbmate requires both `-- migrate:up` and `-- migrate:down` in every file.

- Prepend `-- migrate:up` and append an empty `-- migrate:down` to each existing file. SQL bodies stay unchanged.
- `0011_reading_tag_sets.sql` gets a real `-- migrate:down`, being the one migration still under local iteration. `0001`-`0010` keep empty ones. There is no rollback script; rebuild from empty with `docker compose down -v`.
- dbmate stores only versions, so editing applied files is safe for dbmate itself. The old runner's checksum check would reject these edits, which is why this change and the runner switch must land in the same PR.
- This PR is the single allowed exception to the "migrations are immutable" CI check.

### 3. Version naming going forward

- `dbmate new <name>` generates `YYYYMMDDHHMMSS_<name>.sql`. Those versions sort after `0011` both numerically and as strings.
- Recommended: timestamps from `0012` on (dbmate default). Once a timestamp lands, a new `NNNN_` file would sort lower and fail `--strict`.
- Alternative: keep hand-numbered `NNNN_` files and skip `dbmate new`.
- Decision needed before Phase 3.

### 4. Credentials and targets

| Context         | Variable                  | Points at                                  | Where it lives                                |
| --------------- | ------------------------- | ------------------------------------------ | --------------------------------------------- |
| Local tests     | `TEST_DATABASE_URL`       | `test_db` on 5422, with `?sslmode=disable` | The root `test:db` script exports it          |
| Rehearsal       | none — pass `-u` directly | `dev_db` (Neon Local) on 5432              | The command line; a shell override is ignored |
| CI tests        | `TEST_DATABASE_URL`       | `test_db` on 5422, same compose service    | The same `test:db` script                     |
| Staging migrate | `MIGRATION_DATABASE_URL`  | Neon staging, direct host (no `-pooler`)   | GitHub environment `staging` secret           |
| Prod migrate    | `MIGRATION_DATABASE_URL`  | Neon prod, direct host                     | GitHub environment `production` secret        |
| App runtime     | `DATABASE_URL`            | Neon pooled host                           | Firebase secret (unchanged)                   |

Rules:

- No script ever runs bare `dbmate`. The target is always explicit: `-u` for the local test database, `-e MIGRATION_DATABASE_URL` for a remote. This replaces `target.ts`'s guard.
- No env file configures the test database. Its coordinates are config, not a secret, and live in two committed places only: `docker-compose.yaml` declares the container, and the root `test:db` script exports the URL for both dbmate and the suite. A dotenv file would be a third definition that is gitignored, which is why CI and local drifted in the first place.
- `export` inside an npm script propagates to every later command in the `&&` chain, including the `pnpm --filter` child. Overriding from the shell therefore does not work; edit the script.
- The earlier `node --env-file-if-exists=… node_modules/dbmate/dist/cli.js` form is gone. It existed because the npm `dbmate` bin is a shell shim running `node node_modules/dbmate/dist/cli.js "$@"`, and Node v22 claims `--env-file` wherever it appears in argv, failing outright when the file is missing -- which is how CI broke on the first push. With `-u` there is no env-file flag to route, so the shim is harmless.
- dbmate's Go dotenv loader still reads the root `.env` if one exists. `-u` takes precedence over anything it finds.
- Remote targets use `migrate`, never `up` (which creates databases) and never `drop`/`load`. No npm script wraps `drop`.
- dbmate requires TLS unless `sslmode=disable`. Local and CI test URLs need `?sslmode=disable`, and Neon URLs keep `sslmode=require`. Confirm `pg` in `functions/src/testing/db.ts` still connects with the added query param.
- Migrations must use Neon's direct host. The `-pooler` endpoint is PgBouncer in transaction mode, which can't hold `--migration-lock`.

### 5. `db/schema.sql`

- Generate it from `test_db` (built purely from migrations), not from Neon, so it's deterministic and has no Neon-specific objects.
- Commit it. PRs then show the schema diff.
- `pg_dump` must be at least the server's major version (18 locally). Check the local macOS `pg_dump --version`. In CI, either install `postgresql-client-18` from PGDG or run `pg_dump` inside the service container. The exact approach is decided in Phase 4.
- Remote runs pass `--no-dump-schema`.

## Scripts (root `package.json`)

```jsonc
"db:new":  "dbmate new",
"test:db": "docker compose --profile test up -d --wait && export TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5422/bookbingo_test?sslmode=disable && dbmate -u $TEST_DATABASE_URL --no-dump-schema migrate --strict && pnpm --filter @bookbingo/functions run test:db"
```

There are no `db:migrate`, `db:status`, `db:rollback` or `db:dump` scripts. Migrations are applied to `test_db` by `test:db`, which CI's `test_db` job also runs. No job applies them to staging or prod yet, and nothing runs by hand against a remote. `rollback` and `dump` would have reported success while doing nothing, since `0001`-`0010` have empty down sections and no schema file is committed.

- `test:db` is the only consumer: it starts the container, migrates it, and runs the suite under one exported `TEST_DATABASE_URL`.
- CI's `test_db` job runs `pnpm run test:db` and nothing else. No service container, no job env, no env file.

## Authoring conventions (add to `README.md` and `CLAUDE.md`)

- Never edit or delete a merged migration. Fix forward with a new one.
- Write a `-- migrate:down` where practical. It's for local iteration. Production fixes go forward.
- Use expand/contract for breaking changes: add the column, ship code, then drop the old column in a later PR.
- Start risky DDL with `set lock_timeout = '5s';`.
- `create index concurrently` goes in its own file with `-- migrate:up transaction:false`.
- After editing an unmerged migration locally, run `docker compose down -v` and let `pnpm test:db` rebuild from empty.

## Phases

### Phase 1: tooling on a branch (no remote writes)

- [x] `pnpm add -D -w dbmate`. No `onlyBuiltDependencies` entry needed: the platform binaries are optional dependencies with no install script.
- [x] Add `-- migrate:up` / `-- migrate:down` markers to `0001`…`0009`.
- [x] Add `0010_adopt_dbmate.sql` (guarded `DO` block, see decision 1). The pre-existing unapplied `0010_reading_tag_sets.sql` became `0011_`.
- [x] Replace the `db:*` scripts as above. `functions/.env.example` is deleted; `test:db` needs no env file.
- [x] Run `pnpm test:db` on an empty `test_db`. `db/schema.sql` is not committed; `--no-dump-schema` is passed everywhere.
- [x] Rehearsal: seeded a throwaway Postgres 18 with the legacy `schema_migrations` (`name`/`checksum` not null) and rows for `0001`…`0009`, then ran `migrate --strict`. `0010` and `0011` applied; the old rows kept `name`/`checksum`, the new rows got nulls. Decision 1 holds.
- Verify: `pnpm test:db` passes.

### Phase 2: remove the old runner

- [x] Delete `scripts/migrate/` (`main.ts`, `migrations.ts`, `target.ts` and their tests).
- [x] Remove the `scripts/lib` modules used only by the runner: `args.ts`, `log.ts`, `postgres.ts` and the `index.ts` barrel, with their tests. `bruteForceFeasibility.ts` imports `lib/bruteForce.js` directly and is unaffected. `pg`, `@types/pg` and `zod` left `scripts/package.json`, which now declares no dependencies.
- [x] Update `CLAUDE.md` and `docs/canonical-catalog-roadmap.md`. `README.md` and `functions/CLAUDE.md` needed no runner edits; they were rewritten in Phase 1.
- Verify: `pnpm verify` and `pnpm test` pass.

### Phase 3: CI on pull requests

- [x] The `test_db` job runs `pnpm run test:db`, the same script a developer runs.
- [ ] Add a check that fails when the PR modifies, renames, or deletes files in `db/migrations/`:
      `git diff --name-only --diff-filter=MRD origin/main...HEAD -- db/migrations/` must be empty.
- [ ] Add a schema-drift check: after migrating, dump and run `git diff --exit-code db/schema.sql`. This needs a `pg_dump` 18 decision (see decision 5).
- Verify: a throwaway PR that edits `0002_books.sql` fails, and one that adds a new file passes.

### Phase 4: staging migrate on merge

- [ ] Create GitHub environment `staging`, restricted to `main`. Add secret `MIGRATION_DATABASE_URL` (Neon staging, direct host).
- [ ] Add job `migrate_staging`: `needs: [verify, test, test_db]`, the same `if:` as `deploy_functions_staging`, `environment: staging`, `concurrency: { group: neon-staging, cancel-in-progress: false }`.
- [ ] Make `deploy_functions_staging` depend on `migrate_staging`.
- Verify: merge a no-op migration (`select 1;`) and confirm the staging `schema_migrations` row appears before functions deploy.

```yaml
migrate_staging:
  needs: [verify, test, test_db]
  if: github.event_name != 'pull_request' && vars.ENABLE_STAGING_DEPLOY == 'true'
  runs-on: ubuntu-latest
  environment: staging
  concurrency: { group: neon-staging, cancel-in-progress: false }
  steps:
    - uses: actions/checkout@v7
    - uses: pnpm/action-setup@v6
    - uses: actions/setup-node@v7
      with: { node-version-file: .nvmrc, cache: pnpm }
    - run: pnpm install --frozen-lockfile
    - run: pnpm exec dbmate -e MIGRATION_DATABASE_URL --no-dump-schema --migration-lock migrate --strict
      env:
        MIGRATION_DATABASE_URL: ${{ secrets.MIGRATION_DATABASE_URL }}
```

### Phase 5: prod migrate via approval

- [ ] Confirm Neon point-in-time restore is available on the prod project, and note its retention window.
- [ ] Create GitHub environment `production`: required reviewer (you), restricted to `main`, secret `MIGRATION_DATABASE_URL` (Neon prod, direct host).
- [ ] Add a `migrate_prod` workflow (`workflow_dispatch`, or a job after staging that waits on approval) with `concurrency: neon-prod`. It runs `dbmate status` first, then the same `migrate` command as staging.
- [ ] Run it for `0011` first. This is the step that adopts dbmate on prod.
- Verify: `dbmate status` against prod (from the workflow) shows nothing pending. Prod functions still pass a smoke check.
- After this, prod migrations never run from the laptop. `pnpm run deploy:all:prod` stays manual but runs only after `migrate_prod` succeeds.

## Optional hardening (later)

- Separate Neon roles: a migration role with DDL rights on `public`, and an app role with DML only for `DATABASE_URL`.
- Use Neon's API to create a per-PR branch, run `migrate` there, and delete the branch afterwards. This catches failures that an empty database can't.
- Move the prod deploy into CI (`deploy_functions_prod` with `needs: migrate_prod`), reusing the WIF pattern from staging.

## Risks and open questions

- Neon's Postgres major version isn't recorded in the repo (`docs/canonical-catalog-roadmap.md` notes this too). Confirm it before choosing a `pg_dump` version.
- `0011`'s same-transaction assumption must hold. The Phase 1 rehearsal proves it before staging.
- Staging and prod are at `0009`. `0010_adopt_dbmate.sql` must sort before any migration dbmate applies to them, which is why the tag-sets migration was renumbered to `0011` — it was unapplied everywhere, so it was still free to move.
- The pnpm binary install policy for `dbmate`'s platform packages.
- Timestamp vs `NNNN_` naming (decision 3).

## Out of scope

- Moving the prod app deploy into CI.
- Seed data and Neon Local workflow changes.
- An ORM or query builder.
