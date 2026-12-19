# #539 Run the jobs for every person

- Issue: https://github.com/sirloinbh/money-ledger/issues/539 (epic sirloinbh/project-standards#1321, stage 3 of #444)
- Branch: `feat/539-jobs-per-person`
- Migrations 070 (adds a table) and 071 (widens a key) rewrite no rows, so no user OK is needed. Rollback steps below.

## Purpose

After #444 every table is scoped to a person, but the background jobs ran as the owner (`OWNER_USER_ID`). A second person got none of them. Now each job runs once per known person, one person's failure never stops the others, and the daily pick is one per person per day. KakaoTalk stays the owner's.

## Changes

- `database/migrations/070_people.sql`: `app_people (user_id, first_seen_at)`, shared on purpose (only shared-auth ids, no row-level security). Adds a table only.
- `backend/src/people.ts`: `recordPersonOnFirstRequest` (a middleware after the sign-in that writes the person once per process; a failed write is tried again) and `listPeople` (the owner first, then everyone in `app_people`).
- `backend/src/per-person.ts`: `forEachPerson(queue, people, log)` wraps a queue's handler: it runs once per person inside `runAsUser`, so the scoped pool shows that person's rows only. A failed person is logged (queue name and message, never the id) and the others still run; the job throws at the end when anyone failed, so pg-boss retries it (every handler is safe to run twice).
- `backend/src/server.ts`: `jobPool = scopedPool(pool)` (no fixed owner). Per person: daily saves (fixed costs, reports, net worth), the open account snapshot after the price fetch, day trade, daily summary, budget alerts, daily pick, long hold. Shared once on the plain pool: the price fetch, news, base rate and KRX holidays (their tables hold no person's data). The Kakao service uses the owner's pool.
- Price fetch: `trackedUsSecurities(db, now, heldByPeople)` adds the US securities every person holds, because row-level security hides other people's holdings from the shared fetch. `heldUsSecurityIds` reads one person's holdings; the server unions them over `listPeople`.
- `database/migrations/071_daily_picks_per_person.sql`: `daily_picks` `UNIQUE (pick_date)` becomes `UNIQUE (user_id, pick_date)` (the `user_id` column exists since 068); `savePick` conflicts on that key. Widens a key only: no row is read, changed or deleted, so it needs no backfill and no `app.owner_id`.
- KakaoTalk stays owner-only (user choice C, 2026-12-19; #384 removes the money-ledger Kakao code later): the service runs on the owner's pool, the Kakao tables and the `/kakao` owner gate are unchanged, and `ownerOnlyMessenger` (`per-person.ts`) drops a notice sent from another person's job so it never reaches the owner's phone. A person other than the owner gets their data, jobs and in-app results, but no KakaoTalk notice.
- `backend/src/app.ts`: `recordPersonOnFirstRequest` after the first-request category seed.

## While the database role skips row-level security

A job for each person would then see everyone's rows, so `listPeople` returns the owner only (the same rule that lets only the owner use the API). The owner's behavior is unchanged. People other than the owner get their jobs only after the database role is switched to one that row-level security applies to (a user step, as in #444).

## Not done

- Notices for people other than the owner (needs a per-person Kakao connection; the user chose to keep it owner-only).

## Before the merge

1. A fresh dump as `ubuntu` (never sudo); check its size.
2. Rollback of 071: `ALTER TABLE daily_picks DROP CONSTRAINT daily_picks_user_pick_date_key; ALTER TABLE daily_picks ADD CONSTRAINT daily_picks_pick_date_key UNIQUE (pick_date);` (valid while one pick per day exists). Rollback of 070: `DROP TABLE app_people;`.

## Verification

- See the PR for the commands that ran. The integration tests need Postgres and run in CI.
