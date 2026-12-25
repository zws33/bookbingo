# Not-found page plan

## Objective

Give an unknown URL a clear in-app 404 instead of a blank content area. Keep the
existing `reading-list` redirect: it is a migration alias for a removed feature,
not an error.

`SignedInRoutes` currently has no catch-all route. React Router renders nothing
when no route matches, so `/nope` and `/c/ch-1/nope` show the app shell with an
empty `<main>`. The same happens if the `reading-list` route is deleted without
adding a catch-all.

## Decisions

- **A catch-all route is the 404.** `<Route path="*" element={<NotFoundPage />} />`
  renders at the requested URL. Do not redirect unknown paths to `/`, which
  would hide the mistake and confuse users who expected a specific page.
- **Keep the legacy redirects.** `/c/:challengeId/reading-list` redirects to
  My Books, the closest equivalent after the TBR entries became readings in
  #209. The pre-challenge redirects in `SignedInRoutes` stay for the same
  reason. They are explicit aliases, not a substitute for a catch-all.
- **This is a UI 404, not an HTTP 404.** Firebase Hosting rewrites `**` to
  `/index.html`, so every path already returns 200. The app is auth-gated and
  not crawlable, so changing the HTTP status would add server code with no
  user-facing benefit.
- **Signed-out behavior is unchanged.** `App` renders `LandingPage` for every
  URL when signed out, before `SignedInRoutes` exists.

## PR: `feat: add a not-found page for unknown routes`

- Add `app/web/src/pages/NotFoundPage.tsx`:
  - Heading "Page not found".
  - One sentence explaining the page may have moved or the link may be wrong.
  - Links to `/` and `/challenges`, using the existing `Link` and
    `buttonClasses` patterns.
  - Style with the existing page typography and tokens (`font-display`,
    `text-on-surface`, `text-on-surface-variant`).
- In `SignedInRoutes` (`app/web/src/App.tsx`), add
  `<Route path="*" element={<NotFoundPage />} />` at the end of the top-level
  routes, outside `/c/:challengeId`.
- Add a nested catch-all inside `/c/:challengeId` so a typo under a valid
  challenge keeps the challenge layout:
  `<Route path="*" element={<NotFoundPage />} />`. This takes precedence for
  `/c/:id/anything-unknown`; invalid challenge IDs still hit
  `ChallengeLayout`'s existing "Challenge not found" state.
- Leave `ChallengeLayout`'s `NotFound` untouched. It handles a challenge that
  cannot be resolved, which is a different case from an unknown path.
- Leave the redirects in `SignedInRoutes` unchanged, including line 48.

## Tests

- Add `app/web/src/pages/NotFoundPage.test.tsx`: renders the heading, both
  links, and has no axe violations using `expectNoAxeViolations`.
- Add routing coverage in `app/web/src/App.test.tsx`, using the existing
  `renderApp` helper:
  - Signed in at `/nope` shows "Page not found" inside the app shell.
  - Signed in at `/c/ch-1/nope` with a member challenge shows "Page not found"
    and the challenge layout.
  - Signed in at `/c/missing` still shows "Challenge not found".
  - Signed out at `/nope` still shows the landing page.
  - Navigating from the 404 page to `/challenges` reaches the challenge list.
- Existing tests already cover the `reading-list` redirect through
  `renderApp`; confirm none break.

## Verification

Run `pnpm run verify` and `pnpm run test` before committing.

## Out of scope

- **Error boundary:** `main.tsx` already wraps `App` in `ErrorBoundary`, which
  covers runtime errors. No change is needed for this work.
- **HTTP 404/410 and redirect status codes:** not available without moving
  routing decisions to Firebase Hosting or Cloud Functions.
- **Removing the `reading-list` redirect:** if it is removed later, the new
  catch-all already gives the correct fallback.
