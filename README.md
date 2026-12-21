# BookBingo

A book reading competition tracker for book clubs. Log the books you've read, tag them with bingo categories, and compete with friends to see who can read the most diverse collection.

## What is BookBingo?

BookBingo turns reading into a friendly competition where you:

- Track books across 49 different categories (43 book-assignable + 6 manual)
- Earn points for both volume and variety of reading
- View your progress on a visual 7×7 bingo board
- See a score breakdown showing variety, volume, and balance contributions
- Compare scores with other members of your book club

The scoring algorithm rewards balanced reading across many categories while still recognizing readers who complete many books. The goal is to motivate exploration, not just volume.

## Getting Started

### Prerequisites

- [Node.js](https://nodejs.org/) (v22 — pinned via `.nvmrc` and used in CI)
- [pnpm](https://pnpm.io/) (v11 — pinned via `packageManager` in the root `package.json`)

### Running Locally

```bash
# Clone the repository
git clone https://github.com/zws33/bookbingo.git
cd bookbingo

# Install dependencies
pnpm install

# Start the local stack: Postgres, the Auth and Functions emulators, and Vite
pnpm run dev
```

Open http://localhost:5173 in your browser and pick a test user under "Sign in
as a local test user". The Emulator UI is at http://127.0.0.1:4000.

`pnpm run dev` needs Docker and nothing else: no env file, no Firebase login.
It starts `local_db` (Postgres on port 5423), migrates it, connects the
functions as `bookbingo_app`, then runs the emulators under the
`demo-bookbingo` project. A `demo-` project has no live resources, so nothing
local can reach staging or prod. The functions read their secrets from
`functions/.secret.local`, which the script writes on first run.

The first run seeds four users and a challenge with readings by calling the
real callables (`pnpm run seed:local`). Data persists across restarts: Postgres
on the `pgdata_local` volume, Auth accounts in `.emulator-data/` (written when
the emulators stop cleanly). `pnpm run db:local:reset` deletes both, and the
next `pnpm run dev` seeds again.

Book search still calls the real Open Library from the local functions.
Feedback fails, because the local `GITHUB_PAT` is a dummy.

### Neon Local (experiments against prod-shaped data)

`dev_db` runs [Neon Local](https://neon.com/docs/local/neon-local), which proxies
a Neon branch on `localhost:5432`:

```bash
docker compose --profile dev up -d --wait dev_db
```

It reads `NEON_API_KEY`, `NEON_PROJECT_ID` and `PARENT_BRANCH_ID` from the root
`.env` (compose interpolates that file; nothing else in the repo reads it).

**The branch is ephemeral.** `PARENT_BRANCH_ID` makes the container create a
child branch on start and delete it on stop, so every `up` is a fresh copy of
the parent and nothing survives `down`. Schema or data worth keeping has to be
captured as a migration or a script before the container stops.

Point the application at it, and nothing else:

```
DATABASE_URL=postgres://neon:npg@localhost:5432/bookbingo
```

It is not a substitute for `test_db`. The harness truncates every table between
tests, so a prod copy would be emptied anyway, and `requireTestDatabaseUrl`
rejects any database whose name does not end in `_test`.

For local runs against a real Firebase project, copy `app/web/.env.example` to
`app/web/.env.staging` or `app/web/.env.prod`, fill in the values, and use the
matching script: `pnpm run dev:web:staging` or `pnpm run dev:web:prod`.

## Project Structure

```
bookbingo/
├── lib/
│   ├── types/src/        # Shared TypeScript types (Tile, BoardConfig, Book, ScoringInput, ScoreBreakdown, …)
│   └── util/src/         # Cross-platform utilities (logger)
├── app/
│   └── web/src/          # React web application (Vite + Tailwind + Firebase)
├── functions/src/        # Firebase Cloud Functions (callable API over Postgres)
└── docs/                 # Design documents
```

The workspace packages live under `app/*` and `lib/*`, plus the top-level
`functions` package. They reference each other as `@bookbingo/*` workspace
dependencies.

## Architecture

The project enforces a strict boundary between business logic and the application layer:

- **`lib/`** — Pure TypeScript, framework-agnostic: the shared types every package reads and cross-platform utilities. No React, no Firebase.
- **`functions/`** — The callable API over Postgres, and where every domain rule lives. `functions/src/domain/` is pure and unit-testable: scoring engines, validation, statistics. Each module with persistence splits into `store.ts` / `handler.ts` / `present.ts`; `index.ts` is the only module naming a concrete repository.
- **`app/web/`** — React + Firebase. Consumes `lib/` types, handles UI and auth. Every read and write goes through a callable; `firebase/firestore` is ESLint-banned.

When adding a feature, start in `functions/src/domain/` (logic + tests), then its store and handler, then wire it into `app/web/` (UI). Never import React or Firebase into `lib/`.

## Development

### Verification chain

Run this after every change before committing:

```bash
pnpm run verify
```

`verify` runs `format:check -> lint -> build -> typecheck` in that order. The
build step intentionally comes before typecheck because `functions/` resolves
`@bookbingo/lib-types` from built workspace output.

`verify` does not run tests. CI runs them as separate jobs (`test` and
`test_db`); run them locally with:

```bash
pnpm test                  # Unit tests, all workspaces (builds lib/ first)
pnpm run test:db           # Postgres tests, needs Docker (same command CI runs)
```

### Individual commands

```bash
pnpm run typecheck         # Type-check workspace packages with tsc --noEmit
pnpm run lint              # Lint the repo
pnpm run format            # Format with Prettier
pnpm run build             # Compile all packages with tsc --build
pnpm run test:db           # Start test_db, apply db/migrations/, run the *.db.test.ts suite
pnpm run dev               # Local stack: local_db, Auth and Functions emulators, Vite
pnpm run seed:local        # Seed the running local stack if it is empty
pnpm run db:local:reset    # Delete local Postgres data and emulator accounts
```

### Environments

Besides the local `emulator` mode above, the web app can run against a real
Firebase project, chosen by mode:

```bash
pnpm run dev:web:staging   # Staging environment
pnpm run dev:web:prod      # Production environment
```

Each reads `app/web/.env.<mode>`; copy `app/web/.env.example` to
`app/web/.env.staging` or `app/web/.env.prod` and fill in real values. CI reads
the same keys from GitHub secrets, so a local build and a CI build resolve
config identically.

`functions/` runs only when deployed. The only database a local command touches
is `test_db`, via `pnpm run test:db`.

## Scoring System

Each book can be tagged with up to 3 categories (tiles). One designated freebie book can cover unlimited categories, and its tiles are scored exactly like any other book's. All books and all categories count equally — there are no difficulty tiers or bonus multipliers. The score formula is:

```
S = k + Σᵢ Σ_{j=2}^{cᵢ} ρ(j)
```

- `k` — tags holding at least one book. A tag's first book is a full point, never diminished, so covering a new category is the highest-value move.
- `ρ(j)` — the value of the j-th book within a tag, defined for `j ≥ 2`. The inner sum starts at 2, so coverage and repeats never double-count.

**Engine.** `SHIFTED_HARMONIC` is the only engine registered in `domain/scoringEngines.ts`. It uses `ρ(j) = y·a/(j − 2 + a)`, a logarithmic tail with no ceiling on what one tile can yield, where `y` — the value of a tile's first repeat — rises with coverage. Broader coverage decays slower, which is what makes a new tile always worth at least 1 point.

Scoring reads no measure of how unevenly books are spread across tiles. Any such term — standard deviation, coefficient of variation, books per tag — breaks "more is always better," because adding a book can worsen the spread while adding to the total.

**Selection.** Which engine scores a challenge is a `challenge_scoring_config` row, read on every scoring call; a challenge with no row is scored with the default, `SHIFTED_HARMONIC`. No score is persisted — every score is recomputed on read — so switching a challenge's engine rescores its whole history, and switching back restores the previous numbers exactly.

Scores are computed server-side and arrive with the readings they were computed from. The engine lives in [`functions/src/domain/`](functions/src/domain/); [`docs/scoring-model.md`](docs/scoring-model.md) carries the parameters and invariants.

## Tech Stack

| Layer           | Technology                                          |
| --------------- | --------------------------------------------------- |
| Language        | TypeScript (strict, ESM only)                       |
| Web app         | React 19 + Vite + Tailwind CSS                      |
| Backend         | Firebase (Auth, Functions, Hosting) + Neon Postgres |
| Testing         | Vitest everywhere; Testing Library in `app/web/`    |
| Package manager | pnpm 11 (monorepo workspaces)                       |
| Build           | `tsc --build` (project references)                  |

## License

This project is licensed under the Apache License 2.0 — see the [LICENSE](LICENSE) file for details.
