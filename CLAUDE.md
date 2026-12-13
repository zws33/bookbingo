# BookBingo

Book reading bingo card tracker — a hobby project for a book club competition among friends. Users log books, tag them with categories, and earn scores that reward both volume and variety.

## Tech Stack

- **Backend**: Neon Postgres, reached only from `functions/`; Firebase for Cloud Functions, Auth and Hosting
- **Package manager**: pnpm workspaces — never use `npm` or `yarn`

## Code Style

- ESM only. No CommonJS (`require`, `module.exports`).
- Prefer `const` over `let`. Never use `var`.
- Formatting is handled by Prettier — do not manually align code. Prettier owns **every** tracked file type (`.ts`, `.tsx`, `.js`, `.json`, `.css`, `.md`); `.prettierignore` carves out build output, dependencies, and Firebase local state.
- `verify` fails on unformatted files, so run `pnpm run format` before committing.
- Comments record constraints that are not derivable from the code. No file-header docblocks, no per-function summaries, no comments restating what a name already says.

## Data

**Nothing a user created is deleted implicitly.** See `functions/CLAUDE.md` for how that is enforced, and for the rest of the `functions/` architecture.

## Database Migrations

`db/migrations/` is dbmate's. `pnpm run db:new` creates one; `pnpm run test:db`
applies them to `test_db`. No job applies them to staging or prod yet, and
nothing runs by hand against a remote.

- Never edit, rename or delete a merged migration. Fix forward with a new one.
- `0001`-`0010` have empty `-- migrate:down` sections, so there is no rollback
  path. Write a real one only while a migration is still unmerged.
- Expand/contract for a breaking change: add the column, ship the code, drop the
  old column in a later PR.
- Start risky DDL with `set lock_timeout = '5s';`.
- `create index concurrently` goes in its own file, under
  `-- migrate:up transaction:false`.
- The target is always explicit: `-u` for the local test database,
  `-e MIGRATION_DATABASE_URL` for a remote. `DATABASE_URL` is never a migration
  target, and no script runs bare `dbmate` or wraps `up`, `drop` or `load`.
- A remote migration uses Neon's direct host. The `-pooler` endpoint is
  PgBouncer in transaction mode and cannot hold `--migration-lock`.
- dbmate requires TLS unless the URL carries `sslmode=disable`, which only the
  local and CI test URLs do.

## scripts/ Architecture

A directory per entry point over one shared module. `pnpm run <name>` points at
`scripts/<name>/main.ts`.

- `scripts/lib/` is the shared surface, imported by module (`../lib/<name>.js`).
  Nothing in here names a script. There is no barrel file.
- A guard coupled to one script's CLI contract or environment stays in that
  script's directory, not in `lib/`. A helper that hardcodes an environment
  variable name or a flag is such a guard.
- Paths resolve from `import.meta.url`, never cwd, so a script reads the same
  files whichever directory it is run from.
- Database migrations are not a script. Nothing in `scripts/` migrates.

## Git

Use conventional commit format (the PR title becomes the squashed commit message):

- `feat: add score calculation for multi-tag books`
