# 384 Remove the mock trading, picks, news and Kakao backend

- Issue: https://github.com/sirloinbh/money-ledger/issues/384 (parent #382)
- Branch: `chore/384-remove-mock-backend`

## Purpose

Mock trading and everything that served only it run in [mock-trading](https://github.com/sirloinbh/mock-trading). Both apps ran the same jobs until now.

## Decisions

- **KakaoTalk is dropped here, and budget overruns show in the app only** (user decision on 2026-11-29, on the issue). KakaoTalk was never connected in money-ledger: on 2026-12-30 the server had no connection row, no sent alert and no KakaoTalk key, so no alert that used to arrive is lost.
- The tables and their rows stay until #385, and so do their names in the backup list (`backend/src/backup.ts`). This change has no migration.

## Changes

- Removed `mock/`, `picks/`, `news/`, `kakao/`, `benchmark.ts`, `benchmark-fetch.ts`, `ledger/budget-alert.ts`, and from `prices/` the KIS client, the KRX holiday calendar and the Bank of Korea base rate, with their routes, jobs and tests. Portfolio assets use none of them; `prices/` keeps KRX, Tiingo and the Eximbank rate.
- Jobs left: `daily-prices` and `daily-saves`. The job runner removes the schedules of the queues that are gone when the server starts (`standard/jobs.ts`).
- The daily price fetch no longer reads the mock holdings, and its after-fetch step (the account snapshot) is gone.
- `scopedPool` lost its fixed-user option, which only the KakaoTalk skill and notices used.
- `/api/me/summary` no longer counts mock accounts and orders.
- `budget-banner.tsx`: the Dashboard and the Ledger page name the categories that reached or passed this month's budget. It reads `/api/ledger/budgets`, whose `status` is the over-budget check.
- `compose.yaml`, `.env.example`: the settings below are gone. `docs/openapi.json` is regenerated. `docs/price-source.md` points to mock-trading for the moved parts.
- `docs/kakao-webhook-access.md` is deleted; the last version is at https://github.com/sirloinbh/money-ledger/blob/3036aaf/docs/kakao-webhook-access.md.

## Settings no longer used by money-ledger

Nothing was removed from SSM or the server; these can be cleaned up by hand. `KIS_APP_KEY`, `KIS_APP_SECRET`, `ECOS_API_KEY`, `NAVER_CLIENT_ID`, `NAVER_CLIENT_SECRET`, `NEWS_SOURCE`, `ANTHROPIC_API_KEY`, `PICK_MODEL`, `PICK_SOURCE`, `KAKAO_REST_API_KEY`, `KAKAO_CLIENT_SECRET`, `KAKAO_REDIRECT_URI`, `KAKAO_TOKEN_KEY`, `KAKAO_APP_URL`, `KAKAO_SKILL_SECRET`, `KAKAO_ALLOWED_USER_IDS`.

- SSM parameters named in the old `.env.example`: `/sirloinbh/money-ledger/anthropic-api-key` and the shared `/sirloinbh/shared/naver-client-id` and `/sirloinbh/shared/naver-client-secret`. Check that mock-trading or another app does not read one of them before deleting it.

## Checked before the removal (read-only, 2026-12-30)

- No job in money-ledger acts on an open mock position: there is no mock position or order at all.
- mock-trading runs the same jobs: its news job completed on 2026-12-30 at 07:30, its pick job at 08:00, and its day trade and long hold checks until 15:59 the same day.

## Verification

- `npm run format`, `npm run lint`, `npm run typecheck` (both workspaces), `npm run contract:check`, `npm run standards:check`: passed. `npm run knip`: nothing left unused by this change.
- Backend unit tests that need no database (`openapi`, `per-person`, `user-scope`, `sign-in`, `compose-env`, `prices`, `runtime` and others): passed. Frontend tests of the banner, budgets, Ledger, Dashboard and app shell: passed.
- Not run locally: the DB integration tests, the full suites and the e2e run. They run in CI.
- New tests: `budget-banner.test.tsx`, a Dashboard test with a passed budget. The price tests that watched the after-fetch step now watch the `price_fetch_run` log line.
