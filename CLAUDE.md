# BookBingo

Book reading bingo card tracker — a hobby project for a book club competition among friends. Users log books, tag them with categories, and earn scores that reward both volume and variety.

## Tech Stack

- **Language**: TypeScript (strict mode, ES2022, ESM only)
- **Web app**: React 19 + Vite + Tailwind CSS
- **Backend**: Neon Postgres, reached only from `functions/`; Firebase for Cloud Functions, Auth and Hosting
- **Package manager**: pnpm workspaces — never use `npm` or `yarn`
- **Tooling**: ESLint, Prettier, tsx

## Code Style

- ESM only. No CommonJS (`require`, `module.exports`).
- Prefer `const` over `let`. Never use `var`.
- Formatting is handled by Prettier — do not manually align code. Prettier owns **every** tracked file type (`.ts`, `.tsx`, `.js`, `.json`, `.css`, `.md`); `.prettierignore` carves out build output, dependencies, and Firebase local state.
- `verify` fails on unformatted files, so run `pnpm run format` before committing.
- Comments record constraints that are not derivable from the code. No file-header docblocks, no per-function summaries, no comments restating what a name already says.

## functions/ Architecture

Clean Architecture. Each domain module with persistence (`books/`, `challenges/`, `readings/`, `tags/`, `tbr/`, `users/`) has these files:

- `store.ts` — the repository interface, its challenge-scoped entities, and an `xRepository()` factory. The only layer that reaches the database. Entities carry `Date`, not ISO strings. `db/` owns the pool, `inTransaction` and `dbErrors`; `common/pgErrors.ts` maps a SQLSTATE to a `DomainError` by constraint name and stays pure. Each repository factory builds one `mapError = dbErrors('<name>', rules)` and every catch goes through it, so the storage layer logs its own `db.rejected`/`db.error` with the SQLSTATE and constraint. Handlers log what they were attempting and name no storage technology — `reportWriteFailure` carries no `stage`.
- `handler.ts` — an `xHandlers(...repos)` factory returning a plain object of closures. Never a class: `callable(x.method, …)` passes the method unbound, so `this` would be lost.
- `present.ts` — the response DTO and its mapper. Owns ISO encoding and returns the nested `book: Book`.

Rules:

- `index.ts` is the composition root and the only module that names a concrete repository. Handler dependency parameters are suffixed `*Repo`.
- Inner layers throw `DomainError` (`common/errors.ts`); `callable.ts` maps it to an `HttpsError` at the boundary. A `corrupt` message is never forwarded to the caller.
- Handler tests use a fake repository whose methods reject unless overridden, so an unexpected call fails loudly.
- **Nothing a user created is deleted implicitly.** A foreign key carrying user state is `on delete restrict`, including `reading_tags` and `tbr_entry_tags` against their parent row. Derived configuration cascades. Classify a new child table before choosing: if a human typed it, it restricts.
- `challenges.remove` deletes memberships, tags and the join code by name. Readings and TBR entries refuse it.
- Clearing history is an explicit ordered script, never a repository method: `reading_tags`, `readings`, `tbr_entry_tags`, `tbr_entries`, then `challenges.remove`. It does not exist yet.
- `*.db.test.ts` runs only under `pnpm run test:db` locally, against the Docker Postgres; `verify` runs no tests at all, and CI runs these in their own `test_db` job against a service container. It needs `docker compose up -d --wait` and `functions/.env.local`; an edited migration also needs `docker compose down -v` first, because `schema_migrations` survives both the suite's own reset and a plain `down`. It runs `--test-concurrency=1`: node:test runs files in parallel processes, and against one database the truncates deadlock and seeds vanish mid-test.

## scripts/ Architecture

A directory per entry point over one shared module. `pnpm run <name>` points at
`scripts/<name>/main.ts`.

- `scripts/lib/` is the public surface. Nothing in here names a script. Import it as `../lib/index.js`.
- A guard coupled to one script's CLI contract or environment stays in that
  script's directory, not in `lib/`. For example, something like `resolveDatabaseTarget` should be private to
  `migrate/` because it hardcodes `TEST_DATABASE_URL` and `--database-url`.
- Paths resolve through `fromRepoRoot`, never cwd.
- A secret is read with `promptSecret` and passed to a child process over stdin.
  Never in `argv`, never written to a file.

## Git

Use conventional commit format (the PR title becomes the squashed commit message):

- `feat: add score calculation for multi-tag books`
- `fix: prevent duplicate category assignment`
- `test: add edge cases for freebie book scoring`
- `refactor: extract validation into shared utility`
- `docs: update scoring plan with diminishing returns formula`
