# Workspace UI — implementation plan

Delivers the client half of `docs/reading-model-intent.md`. Delete this file when the work ships.

Blocking: no client path selects a scoring tag, so after the cut every new reading scores zero and no member can fix it. Existing scores survive — `20261215223539` set `is_scoring = true` on every pre-existing row.

Screens in `docs/design/workspace/`, from Stitch. Their tokens are the app's own — same primary, surfaces, Inter and Noto Serif — so nothing is restyled; keep our neutrals, which are warmer than theirs.

## Decisions

1. **My Books becomes the workspace.** It keeps the index route; no new nav entry. `UserBooksPage` keeps `BookList` read-only, so another member's collection is unchanged.
2. **`BookList` stays the read-only presenter.** Editing lives in a new `ReadingEditor` dialog rather than a mode flag, because the read-only page shares the component.
3. **Wording is "could count for" and "counting".** Tiles stays the noun. The editor carries the design's helper line verbatim — "Your private notes on eligible tiles (unlimited). Does not affect score." — which is what keeps a member from editing the wrong set.
4. **Five card states, not three.** `commitment` lumps a library entry in with a candidate, so the chip is derived client-side: no eligible tags → "Want to read"; eligible, none counting → "Not counting yet"; otherwise "N of M counting", or "N counting (unlimited)" on the freebie. No server change — `eligibleTagIds.length` is the test.
5. **A save writes at most two calls, eligible first.** Removing an eligible tag takes its selection with it, and a scoring tag must already be eligible, so `replaceEligibleTags` precedes `replaceScoringTags`. Each is skipped when unchanged.
6. **The scoring selector caps on the reading's `tagBudget`, not `maxTilesPerBook`.** The eligible set is uncapped. Freebie readings report a budget equal to their eligible count.
7. **A plan is previewed, then applied whole.** `applyTagPlan` returns the workspace, which is written straight into the cache.
8. **The editor is the existing `Dialog` at both breakpoints.** The design draws a mobile bottom sheet; a sheet primitive is its own piece of work and the dialog already traps focus and closes correctly.

## What the designs leave open

The screens carry the layout: the `PRIVATE WORKSPACE` eyebrow, the four-metric score bar with "Suggest tiles" inside it, counting tiles as the only chips on a card, filled-with-check against outlined-with-plus in the editor, and a preview of changed books with the score delta and the freebie's destination. Read them for that. These are not drawn:

- **The freebie control.** Cards carry a `FREEBIE` badge but nothing sets it. It goes in the editor below the counting panel, naming the book that loses it.
- **The warning when a counting tile leaves the could-count set**, which silently drops the selection.
- **The counting picker at its cap** — unpicked tiles disabled, with the reason beside the budget chip.
- **"Your selection is already the best we found"**, the preview's empty case, and the pending state behind the button.
- **Read-only mode** when the challenge is not taking writes: the editor never opens and "Suggest tiles" is absent, not disabled.
- The mobile score card reads `COUNTING 25 Counting`, a duplicated label. Render it once.

## Files to change

| Path                                                 | Change                                             |
| ---------------------------------------------------- | -------------------------------------------------- |
| `app/web/src/types/schemas.ts`                       | `WorkspaceSchema`, `TagPlanSchema`                 |
| `app/web/src/data/workspace.ts`                      | New: `getWorkspace`                                |
| `app/web/src/data/optimizer.ts`                      | New: `recommendTagPlan`, `applyTagPlan`            |
| `app/web/src/hooks/useWorkspace.ts`                  | New: one query for readings, tiles, cap, score     |
| `app/web/src/lib/queryClient.ts`                     | `workspace` key                                    |
| `app/web/src/hooks/useInvalidateReadings.ts`         | Invalidate the workspace too                       |
| `app/web/src/components/TileSelector.tsx`            | `options` and `cap` props; used twice              |
| `app/web/src/components/ReadingEditor.tsx`           | New: both tag sets, freebie, delete                |
| `app/web/src/components/TagPlanPreview.tsx`          | New: changed readings, score delta, apply          |
| `app/web/src/components/BookCard.tsx`, `BookRow.tsx` | The five-state chip; counting tiles stay the badge |
| `app/web/src/components/ScoreDisplay.tsx`            | Four metrics, "Suggest tiles" slot                 |
| `app/web/src/pages/MyBooksPage.tsx`                  | Workspace: `useWorkspace`, editor, plan panel      |

## Ordered steps

1. Schemas, both data modules, `useWorkspace`, query key, invalidation.
2. `TileSelector` generalized: `options` defaults to the catalog, `cap` replaces the `isFreebie` branch, and the compact grid becomes the design's pill rows.
3. `ReadingEditor` — could-count set, counting set capped at `tagBudget`, freebie control, delete. Save issues the two replace calls.
4. `MyBooksPage` reads `useWorkspace` and opens the editor; `BookList` gains an `onEdit` callback, unset on the read-only page.
5. `ScoreDisplay` to four metrics, then `TagPlanPreview` and the "Suggest tiles" action.
6. Tests per the conventions in `app/web/src/testing/CONVENTIONS.md`.

## Validation

- Vitest per component; mock at the `data/` seam.
- A reading whose eligible set shrinks below its selection: the server drops the selection, and the editor shows what came back rather than what was sent.
- Cap rejection surfaces the server's message; nothing pre-empts it client-side.
- A plan that assigns `[]` to a reading clears it; a reading with no eligible tags is absent from the plan and keeps what it has.

## Risks

- The design's "Want to read" and "Not counting yet" look alike at a glance; they are a book with nothing recorded against it and a book with notes but no claim. If the two chips read the same, the gradient is lost.
- `BookList` is shared; an editing affordance must not reach `UserBooksPage`.
- `getWorkspace` replaces two queries on this page, so a stale `readings` key could still serve the old shape — invalidate both.
- The optimizer runs `optimizeTagPlanExactly`; at 20-60 readings it is milliseconds, but the button needs a pending state.
