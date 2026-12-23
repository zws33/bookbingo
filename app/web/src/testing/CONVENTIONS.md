# Web test conventions

How component and hook tests are written in `app/web`. `TileSelector.test.tsx`
is the reference example — when in doubt, copy its shape.

Stack: **Vitest + @testing-library/react + @testing-library/user-event**, jsdom
environment. Render through `../testing/test-utils` (wraps `BrowserRouter`,
`QueryClientProvider` and `ToastProvider`), never `@testing-library/react`'s
bare `render`.

## The rules

1. **Interact only through `userEvent`.** Never `fireEvent`, never a manual
   `act()`. `fireEvent.change` sets a value directly and skips the
   focus/keydown/input sequence a real user triggers, so it can pass while the
   interaction fails in reality. `userEvent`'s awaited API already wraps updates
   in `act`. Call `userEvent.setup()` once per test.

2. **Query by accessibility, in priority order:** `getByRole(role, { name })`
   first, then `getByLabelText`, then `getByText`. Never write an OR-regex query
   like `/steps to reproduce|description/i` — if you can't name the element
   unambiguously, the component needs an accessible name, not a looser matcher.
   Prefer exact-string names; reserve regex for genuine substring needs.

3. **Assert observable outcomes only** — what the user sees (a disabled button,
   a "Saving…" label) and what crosses the component boundary (the exact
   `onSubmit` payload or service-call arguments). Never assert on internal
   state or implementation details.

4. **Isolate by construction.** Build fresh props and spies per test via a
   `renderThing(overrides)` factory that returns the handles it creates (`user`,
   `onSubmit`, …). No `vi.fn()` shared at module scope, no reliance on
   `clearAllMocks()` to undo cross-test bleed.

5. **Mock only at the I/O boundary, and minimally.** Callables live in
   `../data/*` and `../lib/*`, so stub the hook or data module a component
   depends on and assert the contract across it. A component that forces heavy
   mocking is a signal to push its I/O toward the edges.

6. **One behavior per test; name the behavior.** Structure Arrange → Act →
   Assert, and pin boundaries explicitly: trimming, whitespace-only input, the
   exact tile-limit edge (3rd allowed, 4th blocked).

7. **Async is deterministic.** Use `findBy*` / `await waitFor(...)` for pending
   UI. Never an arbitrary timeout.

## Anti-patterns

- Mixing `fireEvent` and `userEvent` in one file.
- Wrapping fills in `await act(async () => …)`.
- Module-scoped shared mock functions.
- `getByText('exact product copy')` where a role query would do — it couples the
  test to wording that isn't the thing under test.
