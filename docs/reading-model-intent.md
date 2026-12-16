# Reading model intent

Intent, not an implementation plan: the product direction and the data-model decisions that follow from it. Written as context for later work on the tag planning workspace and the score optimizer.

## The problem

- Tag selection is a one-shot decision made when a book is logged. It is editable afterward, but the alternatives considered are never recorded.
- The app records which tags a reading claims, never which tags it could claim.
- As a member's collection grows, the best distribution of tags across it stops being tractable by hand.
- One added book can change the best assignment for the whole collection, not only its own.
- The optimizer takes eligible tags per reading as its input. That input does not exist in the schema.

## Decisions

### One entity, not two

- `readings` and `tbr_entries` are the same shape — a (challenge, user, book) relationship with a tag set — and neither holds what is wanted.
- They collapse into one entity: a member's relationship to a book within one challenge.
- `book` is unchanged: the canonical work, static, existing outside any user or challenge.
- `reading` keeps its name for the unified entity, since it already means that relationship. `tbr_entry` is retired.
- One reading per (challenge, member, book). A book counts once toward a member's score.
- Nothing a member entered is dropped when the two concepts merge.

### Two tag sets per reading

- **Eligible tags** — the tags the reading could claim. Member judgment, revised over time; never derived from book metadata.
- **Scoring tags** — the subset selected to count. Always a subset of the eligible set.
- Score follows the scoring selection, within what completion allows.
- Completion is explicit and is a scoring precondition: `read_at` null is planned, a timestamp is read. A planned book may hold eligible tags but not scoring tags, and the writes refuse one. Adding a book leaves it planned; marking it read is a deliberate act.
- This reverses the original rule, which held that completion was never a scoring input. That rule was written when `tbr_entries` was a separate table, so a planned book could not hold scoring tags and the rule cost nothing. Unifying the tables removed that guarantee and the optimizer began proposing unread books.

### One state, the rest derived

- Completion is stored. Beyond it, the two tag sets place a reading on a gradient of commitment and nothing stores where it sits.
- Not read — planned, whatever its eligible tags say.
- Read, no eligible tags — a book in the library.
- Read, eligible tags, no scoring tags — a candidate under consideration.
- Scoring tags — a claim.
- Completion is the one state a reading is in; the rest of the gradient is still derived from the tag sets, and none of it is stored.
- Written down because the tag-set rules alone invite re-deriving a status enum.

### Freebie

- The freebie exemption lives on the reading.
- A member plays at most one freebie per challenge.
- Moving it from one reading to another is the one operation that must be atomic. Every other edit is independent.

### No submit step

- Eligible tags, scoring tags and the freebie flag are edited in real time and saved independently.
- The client may present a "submit" affordance, but no commit event, lock or timestamp exists behind it.

### Optimizer

- Runs on demand, by explicit member action. Never live, never continuous.
- Reads every reading's eligible tags — the whole collection, with nothing held back.
- Returns a recommended distribution, which the member keeps or discards.
- The member's manual selection is authoritative.

## Surfaces

- The planning page becomes the member's private workspace for the current challenge: every reading, its eligible tags, its scoring selection, its freebie flag.
- The readings view becomes read-only — readings, the tags selected for scoring, the resulting score.
- A per-member portal holds the reading library and the scoring strategy together.
- Members get fuller CRUD over their own library, eligible sets and selections.
- All of this is private to the member. What other members see is unchanged.

## Still open

- Whether the read-only readings view stays a page of its own or folds into the portal.
- What the workspace and the portal are called in the UI.
- How a recommendation is presented against the current selection, and whether it is applied per reading or all at once.
