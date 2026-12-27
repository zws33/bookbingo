# Open Library cover reliability plan

## Objective

Improve the chance that a book found through Open Library has a thumbnail, both in search results and after a result is selected. Keep book lookup usable when cover metadata is absent or an optional enrichment fails.

## Current behavior

- `OpenLibraryProvider.search` requests the work-level `cover_i`, but not the search response's edition fields.
- `getDetails` uses the first ID in `work.covers`. It already requests one edition for its page count, but does not read that edition's covers.
- `lookupIsbn` requests edition fields and prefers the first edition's `cover_i` over the work's.
- Selecting a search result calls `getDetails` with its work key; the search result's thumbnail is not passed through. A cover in search therefore does not guarantee a cover after selection.
- `fetchDetails` calls `createIfAbsent`, then returns the newly fetched book even if an existing database row was not changed. The response can differ from what is stored.

An inspection of 28 existing books with missing thumbnails found cover IDs for 20: one on a work and 19 on editions. This is a small sample, not a guarantee that search indexes expose those same covers or that an ID still serves an image.

## Implementation

1. Use `scripts/ol-explore/main.ts` to compare work, search and editions responses for representative books, including `/works/OL44344307W`. Confirm which search fields actually return edition cover IDs and how many edition results are returned. Request the useful fields in search; keep its existing cache and avoid a per-result editions request.
2. Centralize cover ID validation and URL construction in the provider. Accept only positive integer IDs, pick the first usable ID rather than blindly using index zero, and treat absent or malformed optional cover metadata as unavailable. Preserve ISBN lookup's edition-first preference; use the work/search cover first for search and details, then a usable edition cover.
3. Extend the existing details editions enrichment to read `entries[].covers` as well as `number_of_pages`. Select from a small, explicitly bounded number of editions and retain the current graceful degradation if the editions request fails. A bounded sample can still miss a cover; do not crawl all editions on an interactive lookup.
4. Check the whole search-to-selection flow. If a search thumbnail is still lost because details cannot find that cover, decide whether a validated cover ID hint should travel with the selected work key. Do not accept a caller-supplied arbitrary URL. This needs request schema, client, handler and provider changes and should not be added unless needed.
5. Decide separately whether fetching a book may fill an existing row's missing thumbnail. If it does, use a conditional update that does not overwrite an existing thumbnail and return the canonical stored book. Otherwise, still resolve the existing returned-versus-stored inconsistency deliberately; do not assume `createIfAbsent` updates metadata.

Open Library's [API guidance](https://openlibrary.org/developers/api) asks clients to cache and identify requests with an application name and contact email or phone number. The current User-Agent names the repository but does not provide that contact. Agree on an appropriate contact before increasing traffic. The [Covers API](https://openlibrary.org/dev/docs/api/covers) can return a blank placeholder for a missing image; consider `?default=false` and the app's image-error behavior when choosing the final URL format. A positive ID alone does not guarantee an image exists.

## Tests and rollout

- Provider tests: work cover, edition-only cover, missing cover, zero/negative and malformed IDs, later valid IDs, and edition failure without losing other details. Cover search, details and ISBN precedence independently.
- Verify that search requests the expected fields and continues to use its cache, without extra requests per result. Exercise both a search response with edition data and one without it.
- Add handler, repository and client tests for any selected-result hint or persistence change, including existing thumbnails and concurrent updates. Verify the selected book and subsequently loaded book agree if persistence behavior changes.
- Run the relevant unit tests and `pnpm run verify`. Deploy functions to staging first, exercise a search and selection for a work whose cover is edition-only, and check logs and the stored result. Deploy to production after staging validation.

## Out of scope

The one-time backfill for existing books is a separate migration. This plan does not require that migration to ship with the provider change.
