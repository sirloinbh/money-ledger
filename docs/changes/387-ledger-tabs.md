# #387 Ledger tabs

- Issue: https://github.com/sirloinbh/money-ledger/issues/387
- Branch: `feat/387-ledger-tabs`

## Changes

- `frontend/src/ledger.tsx`: the Ledger page has five tabs (the shared `SegmentedControl`, as the Dashboard views do): Overview (monthly summary, budget progress, monthly trend), Entries (entries, uncategorized entries), Fixed costs (fixed costs, recurring suggestions), Tax (card deduction estimate), Categories and rules (categories, rules).
- The tab is kept in `?tab=` (`entries`, `fixed-costs`, `tax`, `categories`). Overview is the default and clears the parameter; an unknown value falls back to Overview. Other parameters such as `month` are kept when the tab changes.
- Only the open tab is mounted, so hidden sections load nothing. All sections keep the shared `ledgerKey` query keys.
- The control wraps on a narrow screen and is keyboard operable (Radix toggle group).
- Tests: `frontend/src/ledger.test.tsx` (each tab mounts only its sections, every section is in exactly one tab, URL writing, fallback); `app.test.tsx` updated for the new default tab; `e2e/smoke.spec.ts` opens a tab by address.

## Notes

- The Tax tab is the home for the year-end sections of #391 and #392.
