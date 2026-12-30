# 383 Remove the Mock trading screens from the frontend

- Issue: https://github.com/sirloinbh/money-ledger/issues/383 (parent #382)
- Branch: `chore/383-remove-mock-trading-screens` (replaces the draft PR #419, which conflicted with main)

## Purpose

Mock trading runs in its own app, [mock-trading](https://github.com/sirloinbh/mock-trading), so its screens leave this one.

## Changes

- Removed the `/mock-trading` page, its menu item, the Mock trading card on the Dashboard and the KakaoTalk section of Settings, with the files only they used: `mock-*.tsx`, `mock-query.ts`, `daily-pick.tsx`, `return-comparison.tsx`, `security-search.tsx` (no portfolio screen uses it; the asset form has its own `security-picker.tsx`), `kakao-settings.tsx`, `lib/notice-of.ts` and their tests.
- The old `/mock-trading` address opens the day log, like any unknown address.
- The app name in the top bar and the page title is "Ledger and Assets", the name proposed in sirloinbh/project-standards#1277. The first-run guide no longer mentions mock trades.
- The backup text says "the old mock trading records": the tables and their backup stay until #385.
- Tests: `app.test.tsx` (menu list, the old address), `dashboard.test.tsx` (no mock card or request), `e2e/menu-pages.spec.ts` (one page less).

## Limits and follow-up

- The switcher label (`frontend/src/lib/apps.ts`), the manifest and the offline page are centrally managed and keep the old name until sirloinbh/project-standards#1277 and sirloinbh/project-standards#1232.
- The backend stays as it is until #384; the tables until #385.

## Checked before the merge

- mock-trading is live with the same screens and routes (sirloinbh/project-standards#1273).
- Read-only count on the server on 2026-12-30: money-ledger holds no mock order and no mock position at all, so no trade made after the copy of 2026-11-30 is lost.

## Verification

- `npm run format`, `npm run lint`, `npm run typecheck -w frontend`, `npm run standards:check`: passed.
- `npm run knip`: no unused file or export left from this change (its e2e entries only appear without a test DB URL).
- `app`, `dashboard`, `backup` and `first-run-guide` tests: 37 passed. The full suites and the e2e run in CI.
