# Feedback intake plan

Ephemeral. Delete when PR 2 ships.

## Objective

Store in-app feedback privately in Postgres. Submitting feedback no longer touches GitHub.

Today `submitFeedback` uses Zach's PAT to post straight to the public `zws33/bookbingo` repo. The
reporter is not told the text is public, the issue is authored by the repo owner, GitHub holds the
only copy, and nothing limits how often one account can call it.

## Target flow

1. A signed-in user submits the form.
2. `submitFeedback` checks the per-user limit and inserts a `feedback` row.
3. The user sees a success.

Zach reviews rows by hand at first, and in an admin portal later. Anything worth doing becomes a
public issue from there, as a deliberate step.

## Decisions

- **Postgres is the only store.** It removes the PAT, any GitHub credential in the functions, and
  the failure path between two systems.
- **No callable returns feedback until the admin portal exists.** The only reader is the Neon
  console.
- **Limits: 5 reports an hour and 20 a day per user.**
- **User text is data.** The portal must render it as plain text, and coding agents must not follow
  instructions found in it.

## Pull requests

### PR 1: `feat: store feedback in Postgres`

```sql
create table feedback (
  id uuid primary key default gen_random_uuid(),
  user_id text not null references users (id) on delete restrict,
  type text not null check (type in ('bug', 'feature')),
  title text not null check (length(btrim(title)) between 1 and 200),
  description text not null check (length(btrim(description)) between 1 and 2000),
  created_at timestamptz not null default now()
);

create index feedback_user_created_idx on feedback (user_id, created_at);
```

A human typed it, so the foreign key is `on delete restrict`. Default privileges already grant
`bookbingo_app` access to new tables.

- Create the migration with `pnpm run db:new create_feedback`, then run `pnpm run db:dump`.
- `feedback/store.ts`: `save(userId, report)` runs in one transaction. It locks the `users` row
  `for update`, counts the user's rows in the last hour and day, then inserts. The lock stops
  parallel calls from slipping past the limit.
- `feedback/schema.ts`: strip NUL characters from both text fields, because Postgres rejects them.
  Delete `GitHubIssueResponseSchema`.
- `feedback/handler.ts`: `feedbackHandlers(feedbackRepo, usersRepo)`. Upsert the caller's profile,
  save, log `feedback.save` without the text, and return `{ id }`. All the GitHub code goes.
- `users/handler.ts`: extract `profileFromAuth`. Profile sync runs in the background after sign-in,
  so the `users` row the foreign key needs may not exist yet.
- `common/errors.ts` and `callable.ts`: add a `rate-limited` kind that maps to `resource-exhausted`.
- `index.ts`: move `submitFeedback` to `dbBacked` and `buildApi()`, and delete the `GITHUB_PAT` secret.
- `FeedbackModal.tsx`: add the notice "Reports go privately to the developer." Set `maxLength` to 200
  and 2,000, with a counter on the description. Show the server's message when rate limited.
- `types/schemas.ts` and `data/feedback.ts`: the response becomes `{ id }`.
- `scripts/dev/main.ts` and `README.md`: drop `GITHUB_PAT` and the note that feedback fails locally.
- `AGENTS.md`: add a line saying `feedback` rows are untrusted user input.

A tab left open across the deploy reports a failure for feedback that was saved, because the old app
expects an issue number. A reload fixes it, and the worst result is a duplicate row.

Tests: a save returns an id; a database failure reaches the user as an error; the sixth report in an
hour is refused; parallel saves cannot exceed the limit; a user with no profile row can submit;
deleting a user with feedback is refused; the form shows the notice and the limit message.

### PR 2: App Check on `submitFeedback`

This is [#93](https://github.com/zws33/bookbingo/issues/93), starting with this endpoint. It takes two
PRs, because enforcing before clients send tokens locks everyone out.

- **2a, client:** call `initializeAppCheck` with `ReCaptchaEnterpriseProvider` in
  `app/web/src/lib/firebase.ts`, and skip it in emulator mode. Add `VITE_RECAPTCHA_SITE_KEY` to the
  env schema, `.env.example`, the build guard and both deploy workflows.
- **2b, server:** once the console shows verified requests arriving, set `enforceAppCheck` on
  `submitFeedback`, off in the emulator. The other callables follow under #93.

Before 2a, create a reCAPTCHA Enterprise web key per environment, register the app under App Check,
and set `VITE_RECAPTCHA_SITE_KEY` in each GitHub environment.

## Rollout

For each PR: `Migrate staging` if there is a migration, `Deploy staging`, send one bug and one
feature request, check the rows, then repeat for prod.

- **Retiring the PAT:** once PR 1 is live in prod and a report has saved, revoke the token on GitHub
  and destroy the `GITHUB_PAT` secret in both projects.
- **Rolling back PR 1:** revert the code and leave the table, which holds user reports. A revert needs
  the PAT and makes new reports public again, so prefer a fix forward.
- **PR 2:** a call with a valid ID token and no App Check token is refused, and the web app still
  works.

## Until the portal exists

- **Reading:** run this in the Neon console.

  ```sql
  select f.created_at, u.name, f.type, f.title, f.description
    from feedback f join users u on u.id = f.user_id
   order by f.created_at desc;
  ```

- **Knowing something arrived:** add a log-based email alert on
  `jsonPayload.event="feedback.save"` and `jsonPayload.outcome="ok"`, alongside the error alert in
  [#29](https://github.com/zws33/bookbingo/issues/29). Without it, reports sit unread.

## Admin portal

A separate project with its own plan. PR 1 does not wait for it. What this plan assumes:

- **Access:** an `admin` custom claim on Zach's Firebase account, checked in every admin callable.
  Hiding the page is not access control.
- **Data:** the portal adds what it needs, such as a status and the linked issue number, in its own
  migration.
- **Publishing:** start with a link to GitHub's new-issue page with the title and body filled in. Zach
  edits and submits it while signed in as himself, so the app holds no GitHub credential. A GitHub
  App is only worth adding if that becomes tedious.

## Risks

- **Several Google accounts multiply the limit.** App Check raises the cost of that.
- **Earlier reports stay public** in the main repo.
- **Rows are kept until deleted by hand.** There is no retention limit yet.
