# functions/ Architecture

Clean Architecture. Each domain module with persistence (`books/`, `challenges/`, `readings/`, `tags/`, `users/`) has these files:

- `store.ts` — the repository interface, its challenge-scoped entities, and an `xRepository()` factory. The only layer that reaches the database. Entities carry `Date`, not ISO strings. `db/` owns the pool, `inTransaction` and `dbErrors`; `common/pgErrors.ts` maps a SQLSTATE to a `DomainError` by constraint name and stays pure. Each repository factory builds one `mapError = dbErrors('<name>', rules)` and every catch goes through it, so the storage layer logs its own `db.rejected`/`db.error` with the SQLSTATE and constraint. Handlers log what they were attempting and name no storage technology — `reportWriteFailure` carries no `stage`.
- `handler.ts` — an `xHandlers(...repos)` factory returning a plain object of closures. Never a class: `callable(x.method, …)` passes the method unbound, so `this` would be lost.
- `present.ts` — the response DTO and its mapper. Owns ISO encoding and returns the nested `book: Book`.

Rules:

- `index.ts` is the composition root and the only module that names a concrete repository. Handler dependency parameters are suffixed `*Repo`.
- Inner layers throw `DomainError` (`common/errors.ts`); `callable.ts` maps it to an `HttpsError` at the boundary. A `corrupt` message is never forwarded to the caller.
- Handler tests use a fake repository whose methods reject unless overridden, so an unexpected call fails loudly.
- A foreign key carrying user state is `on delete restrict`, including `reading_tags` against its parent row. Derived configuration cascades. Classify a new child table before choosing: if a human typed it, it restricts.
- `challenges.remove` deletes memberships, tags and the join code by name. Readings refuse it.
- Clearing history is an explicit ordered script, never a repository method: `reading_tags`, `readings`, then `challenges.remove`. It does not exist yet.
- `tbr_entries` and `tbr_entry_tags` outlive the retired `tbr/` module: nothing here reads or writes them, and `drop_tbr` removes them once the backfill is verified in prod. Their constraint mappings stay in `challenges/store.ts` and `tags/store.ts` until then.
- `*.db.test.ts` runs only under the root `pnpm run test:db`, which starts the `test_db` container, migrates it, and exports `TEST_DATABASE_URL` for the suite; CI's `test_db` job runs that same script, so there is one definition of the test database and no env file behind it. `verify` runs no tests at all. An edited migration needs `docker compose down -v` first, because `schema_migrations` survives both the suite's own reset and a plain `down`. Its Vitest project, `db` in `functions/vitest.config.ts`, sets `fileParallelism: false`: against one database, files run in parallel deadlock on their truncates and seeds vanish mid-test.
