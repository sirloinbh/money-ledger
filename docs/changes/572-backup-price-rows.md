# Leave re-fetchable market prices out of the backup file (#572)

- Issue: https://github.com/sirloinbh/money-ledger/issues/572
- Branch: `feat/572-backup-price-rows`

## Problem

The daily fetch stores the close of every Korean security, about 3,000 to 4,000 rows a day. The backup file carried all of them, so it grew by about 0.5 MB a trading day and would pass the 100 MB restore limit.

## Decision: keep the closes the data points at

- The file holds only the closes of securities that another table points at: assets, mock holdings, orders, positions and daily picks. The tables are read from the foreign keys to `securities`, so a table added later counts without a change.
- The other choice, no closes at all, was not taken: after a restore the net worth of a linked asset would be unknown until the next fetch, and closes older than 10 days would never come back.
- The fetch bookkeeping (`price_fetch_state`) of what was left out stays out too: the Korean markets, the daily job, and US tickers nothing points at. Otherwise the restored app would believe it already had those days. Without the rows, the next daily fetch asks for the last 10 days again.
- `securities` stays complete, because ids in the file point at it.

## Restore

- The restore code did not change. A file with fewer closes, without the price tables, or an older file with every close restores.
- After restoring a new file, a Korean security nobody holds has no price until the next daily fetch (12:00 to 18:00 Korean time).
- The restore limit stays at 100 MB, because older files are larger.

## Size

- Before: about 22 MB on the deployed database on 2026-12-29 (record of #565).
- After, and the share of `security_prices`: not measured yet. After the deploy the owner downloads a backup in Settings; its size goes here, and the difference is what the unused closes took. The issue stays open until then.
- Streaming the export is not needed after this change: what remains grows with what a person enters and holds (one close a day per held security), not with the whole market. The receipt photos are the next largest part, and they are inside the same JSON; #591 makes new ones smaller.

## Verification

- `backend/test/backup.integration.test.ts` on a throwaway local PostgreSQL 17, migrated from empty: all cases pass. The new case stores a year of closes for 23 securities, two of them referenced. The file has 731 of the 8,396 closes and only the matching bookkeeping. That file, an older one with every close, and one without the price tables each restore into an empty database.
- Backend typecheck, ESLint on the changed files, Prettier: pass.
- Not run on this PC: the full `npm run check` and e2e (memory limit); CI runs them. No screen changed, so there was no browser check.
