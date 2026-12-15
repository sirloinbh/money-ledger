# #444 Stage 2: user_id and row-level security on the ledger tables

- Issue: https://github.com/sirloinbh/money-ledger/issues/444 (epic sirloinbh/project-standards#1321)
- Branch: `feat/444-user-scope-tables`
- Held: do not merge until the user confirms (production data migration).

Builds on stage 1 (`app.user_id` set per request, `backend/src/user-scope.ts`). Same shape as mock-trading#99 and study-log#715.

## Purpose

Every table that holds a person's own data gets a `user_id` and a forced row-level security policy, so a request sees and writes only the rows of the signed-in user, even if a query forgets its filter.

## Changes

- `database/migrations/068_user_scope.sql`: 37 tables get `user_id` (default: the connection's `app.user_id`, else `local`), `NOT NULL`, an index, `ENABLE` + `FORCE ROW LEVEL SECURITY` and a policy `user_id = current_setting('app.user_id', true)` for read and write. The rows that exist today go to the owner (`app.owner_id`); the file fails and changes nothing when rows exist and it is not set. The one exception: `ledger_categories` on a database with no ledger entries holds only the seeded default categories, so it goes to `local` (a new install and the test database).
- "One per person" keys now include `user_id` (constraints are found by their columns, then re-made):
  - `ledger_payslips (pay_month)` -> `(user_id, pay_month)`
  - `spending_reports (period, start_date)` -> `(user_id, period, start_date)`
  - primary keys `net_worth_snapshots (snapshot_date)`, `ledger_recurring_dismissals (merchant_key)`, `ledger_tax_salaries (tax_year)`, `ledger_tax_settlements (tax_year)` -> `(user_id, ...)`
  - unique indexes `ledger_category_rules (kind, lower(keyword))`, `ledger_entries (source, source_card, source_ref) WHERE source IS NOT NULL`, and the one-open-account index `mock_accounts (user_id) WHERE closed_at IS NULL`
- `ledger_categories (kind, name)` stays globally unique for now (see "Not done"): CI and a new install apply every file twice, and the applied files 059, 060 and 063 name `ON CONFLICT (kind, name)`, which needs exactly that key and cannot be edited (checksums).
- Kept as they are, because they hold ids of one person's rows (already unique across everyone): `(category_id, month)` of `ledger_budgets` and `budget_alerts_sent`, the run keys `(fixed_cost_id|loan_id|savings_id, month)`, `mock_holdings (account_id, security_id)`, `mock_snapshots (account_id, snapshot_date)`, `mock_position_questions (position_id, question_date)`, the `entry_id` / `order_id` links and `mock_orders.request_key`. `daily_picks.pick_date` stays globally unique: the daily pick job runs for the owner only until it is made multi-user.
- `ON CONFLICT` targets changed to match: `ledger/card-deduction.ts` and `ledger/settlement.ts` `(user_id, tax_year)`, `ledger/payslips.ts` `(user_id, pay_month)`, `ledger/reports.ts` `(user_id, period, start_date)`, `portfolio/net-worth.ts` `(user_id, snapshot_date)`, `ledger/entries-store.ts` `(user_id, kind, lower(keyword))`. Targets on shared tables, on identity ids, `(category_id, month)`, `(account_id, ...)` and `pick_date` are unchanged.
- `backend/src/user-scope.ts`: `scopedPool(pool, fixedUserId)` runs every connection as one user; `dbIsolated` and `accessFromEnv` (the server refuses to start without `OWNER_USER_ID` while the database role skips row-level security); `userScope(authEnabled, access)` lets only the owner in while the role skips row-level security and keeps `/kakao` owner-only; `toolsAsCaller` runs each AI tool for the user its signed call names (`caller.owner`), and refuses a non-owner while the role skips row-level security.
- `backend/src/server.ts`: the jobs, the Kakao connection and notices, the daily pick and the public Kakao skill have no signed-in user, so they run as the owner (`OWNER_USER_ID`; `local` without sign-in). The idempotency-key purge keeps the plain pool (that table has no policy). `app.ts` gets `access` and `skillUserId`, and wraps the AI tools with `toolsAsCaller` when the sign-in is on.
- `backend/src/backup.ts`: a restored file's rows belong to whoever restores it (`user_id` is set to the current user on every table that has the column); the download is already the user's own rows through the policy. No new table, so the table lists are unchanged.
- `compose.yaml`, `.env.example`: `OWNER_USER_ID`.
- Tests: `user-scope.integration.test.ts` (with a real non-superuser role, user B cannot see, change, delete or rename user A's entry and category, and its backup holds only its rows; every table is shared on purpose or scoped with a forced policy) and unit tests for the fixed-user pool, the access gate, `accessFromEnv` and `toolsAsCaller`.

## Tables

Person data (37, `user_id` + forced policy): `audit_log`, `budget_alerts_sent`, `daily_picks`, `ledger_budgets`, `ledger_categories`, `ledger_category_rules`, `ledger_entries`, `ledger_entry_photos`, `ledger_entry_splits`, `ledger_fixed_cost_runs`, `ledger_fixed_costs`, `ledger_loan_runs`, `ledger_loans`, `ledger_payslip_lines`, `ledger_payslips`, `ledger_recurring_dismissals`, `ledger_savings`, `ledger_savings_runs`, `ledger_support_marks`, `ledger_support_reminders`, `ledger_tax_salaries`, `ledger_tax_settlements`, `mock_accounts`, `mock_cash_flows`, `mock_holdings`, `mock_orders`, `mock_position_questions`, `mock_positions`, `mock_snapshots`, `net_worth_snapshots`, `portfolio_assets`, `portfolio_income`, `portfolio_prepaid_usages`, `portfolio_trades`, `savings_goals`, `spending_report_changes`, `spending_reports`.

Shared on purpose, no `user_id`:

- `securities`, `security_prices`, `fx_rates`, `price_fetch_state`, `price_api_calls`, `krx_market_days`, `krx_holidays`, `krx_holiday_sync`, `base_rates`, `news_items`: public market data and news.
- `goal_settings`, `goal_metrics`, `level_plans`, `level_results`, `plan_revisions`, `sub_goals`, `goal_links`: the central Level module.
- `app_settings`: an app-wide key/value table that no code reads or writes.
- `idempotency_keys`: already has its own `user_id` in every query and its primary key; the purge job deletes the expired keys of every user, so it has no policy.
- `schema_migrations`: the migration runner's history.

Single-owner until stage 3 (no `user_id`, API paths owner-only): `kakao_connection`, `kakao_login_states`, `kakao_commands` (one KakaoTalk connection).

## Before the merge (user steps, in this order)

1. Back up the database (the in-app download at `GET /api/backup`, or `pg_dump`).
2. On the server: `ALTER DATABASE <db> SET app.owner_id = '<owner's shared-auth user id>'`.
3. In `/opt/money-ledger/.env`: `OWNER_USER_ID=<the same id>`. Without it the new API refuses to start and the deploy rolls back.

## Not done (stage 3)

- Multi-user jobs (price snapshots, fixed costs, reports and net worth, budget alerts, daily pick, day trade, long hold, daily summary), the price fetch (it reads the owner's assets and holdings to choose symbols) and the Kakao connection. Until then the database role should stay one that skips row-level security (the current compose user): only the owner may use the API, and everyone else gets 403.
- `ledger_categories (kind, name)` must become `(user_id, kind, name)` before a second user adds categories (until then a name another user already has is refused with a conflict). It needs 059, 060 and 063 to change to a target-less `ON CONFLICT DO NOTHING`, which changes their checksums: that needs a decision on how to move the recorded checksums.
- New users have no default categories: the seeded ones belong to the owner (or `local`). Seeding categories per new user is stage 3.
- Restoring a backup still clears and replaces the shared tables (`securities`, prices, calendars) in its file; that needs a rule before a second user may restore.

## Verification

- `tsc -p tsconfig.check.json`, eslint and prettier on the changed files: clean. `tsx --test backend/test/user-scope.test.ts`: 10 pass. The integration tests and the migration need Postgres and run in CI (there is no local database and memory is tight on this machine).
