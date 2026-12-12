# functions/ Architecture

Clean Architecture. Each domain module with persistence (`books/`, `challenges/`, `readings/`, `tags/`, `tbr/`, `users/`) has these files:

- `store.ts` — the repository interface, its challenge-scoped entities, and an `xRepository()` factory. The only layer that reaches the database. Entities carry `Date`, not ISO strings. `db/` owns the pool, `inTransaction` and `dbErrors`; `common/pgErrors.ts` maps a SQLSTATE to a `DomainError` by constraint name and stays pure. Each repository factory builds one `mapError = dbErrors('<name>', rules)` and every catch goes through it, so the storage layer logs its own `db.rejected`/`db.error` with the SQLSTATE and constraint. Handlers log what they were attempting and name no storage technology — `reportWriteFailure` carries no `stage`.
- `handler.ts` — an `xHandlers(...repos)` factory returning a plain object of closures. Never a class: `callable(x.method, …)` passes the method unbound, so `this` would be lost.
- `present.ts` — the response DTO and its mapper. Owns ISO encoding and returns the nested `book: Book`.

Rules:

- `index.ts` is the composition root and the only module that names a concrete repository. Handler dependency parameters are suffixed `*Repo`.
- Inner layers throw `DomainError` (`common/errors.ts`); `callable.ts` maps it to an `HttpsError` at the boundary. A `corrupt` message is never forwarded to the caller.
- Handler tests use a fake repository whose methods reject unless overridden, so an unexpected call fails loudly.
- A foreign key carrying user state is `on delete restrict`, including `reading_tags`, `reading_eligible_tags`, `reading_scoring_tags` and `tbr_entry_tags` against their parent row. Derived configuration cascades. Classify a new child table before choosing: if a human typed it, it restricts.
- `challenges.remove` deletes memberships, tags and the join code by name. Readings and TBR entries refuse it.
- Clearing history is an explicit ordered script, never a repository method: `reading_scoring_tags`, `reading_eligible_tags`, `reading_tags`, `readings`, `tbr_entry_tags`, `tbr_entries`, then `challenges.remove`. Scoring before eligible: the subset foreign key restricts. It does not exist yet.
- `*.db.test.ts` runs only under the root `pnpm run test:db`, which starts the `test_db` container, migrates it, and exports `TEST_DATABASE_URL` for the suite; CI's `test_db` job runs that same script, so there is one definition of the test database and no env file behind it. `verify` runs no tests at all. An edited migration needs `docker compose down -v` first, because `schema_migrations` survives both the suite's own reset and a plain `down`. It runs `--test-concurrency=1`: node:test runs files in parallel processes, and against one database the truncates deadlock and seeds vanish mid-test.
