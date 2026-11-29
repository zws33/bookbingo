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

## Git

Use conventional commit format (the PR title becomes the squashed commit message):

- `feat: add score calculation for multi-tag books`
