# ISBN book lookup

Ephemeral. Delete when PR 2 ships.

## Objective

Replace free-text title search with an ISBN field that adds a book in one Open Library call,
`search.json?q=isbn:<isbn13>` with `editions.*` subfields. One call per book added, down from
roughly five. No migration: book ids stay sha256 of `openLibrary:<work key>` and `books` keeps its
shape.

## Decisions

- **Identity stays work-level.** The ISBN and edition key are external refs on the work's book row,
  not an identity. Two members reading different printings get one book; every existing book and
  reading stays valid. One ISBN can sit on several edition records (9781635575637 is on both
  OL28439584M and OL28300471M with different page counts), so an edition key is not a safe id.
- **`search.json?q=isbn:` over `/isbn/` and `api/books`.** It is the only one-request endpoint that
  returns the work key and the author's name together. `/isbn/` costs a 302 and may trigger a slow
  Amazon import on a miss.
- **`parseIsbn` is duplicated,** in `lib/util/src/isbn.ts` and `functions/src/books/isbn.ts`.
  Firebase installs from the uploaded `functions/package.json`, where `workspace:*` does not
  resolve; `functions/` reaches `lib/types` only through tsconfig `paths` for `import type`, which
  erases at compile. `parseIsbn` is runtime code, so it cannot cross that boundary.
- **Local refs are the cache.** `findByExternalRef('isbn', isbn13)` serves a repeat ISBN in zero
  external calls, so the app accumulates its own ISBN table of the books the club reads. The
  10-minute search cache goes away with search.
- **Covers come from `/b/id/<cover_i>`,** never `/b/isbn/`, which is capped at 100 per IP per
  5 minutes.
- **No bulk dump.** The editions dump is ~9.2 GB gzipped against Neon Free's 1 GB. Revisit only if
  the live API's uptime or limits start to hurt.

## Flow

1. Client parses the input; nothing is sent until it is a valid ISBN-13, so typos cost no calls.
2. `lookupBookByIsbn` re-parses server-side, then `findByExternalRef('isbn', isbn13)`.
3. Miss → one provider call. Empty `docs` → `not-found`. 429/5xx → `unavailable`, no retry.
4. `createIfAbsent` writes the book with both refs: `(openLibrary, /works/OL…W)` and
   `(isbn, <isbn13>)` carrying edition key, publisher, publish date and language in `details`.
   An existing work gains only the new ISBN ref.
5. The client shows cover, title and author behind an explicit Add. Open Library carries junk
   records — 9780000000002 has a valid checksum and returns an unrelated poetry book.

## Risks

- Work keys change when Open Library merges duplicate works. Title search has the same exposure;
  this does not change it.
- Manual entry is gone. A book that search and ISBN lookup both miss cannot be logged.
- PR 2 removes callables. Ship the client that stops calling `searchBooks` first.
