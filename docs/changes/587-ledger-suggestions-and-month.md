# #587 #588 Entry suggestions from every date, and one month across the Ledger tabs

- Issues: https://github.com/sirloinbh/money-ledger/issues/587, https://github.com/sirloinbh/money-ledger/issues/588
- Branch: `feat/587-ledger-suggestions-and-month`
- One pull request for both: they are small and change the same ledger screens.

## Changes for #587

- The entry form offers the merchants and recent categories of the newest 100 entries of any date, then those of the listed entries. Before, the day log offered only the shown day, so the first entry of a day had no suggestions.
- `frontend/src/entry-hooks.ts`: `useRecentEntries` reads the existing list route without filters (`GET /api/ledger/entries?page=1&size=100`). The key is under `ledgerKey`, so a ledger change reloads it. On the day log and the ledger page it loads when the form opens, not with the page. A failed load leaves the suggestions out without a message.
- `frontend/src/share.tsx`: the share page passes the same merchants and recent categories.

## Changes for #588

- A new fixed cost starts in the current month, whatever month is shown. Every month since the start gets an entry, so the shown month created expenses that never happened.
- The Entries tab uses `?month=` when the address has no `from` or `to`.
- The month buttons moved from the Overview summary into `frontend/src/month-stepper.tsx`, and the Fixed costs tab has them too. They are disabled while a fixed cost form or an amount confirmation is open: it belongs to the month shown and would lose what is typed.
- Choosing a month removes `from`, `to` and `page` from the address and keeps the other list filters. Any filter on the Entries tab writes its period to the address, so without this the Entries tab would keep the old period after the month changed on Overview. This replaces the #40 rule that the month buttons keep the list period, which dates from when both were on one page.

## Limits

- The other direction is not linked: a period chosen on the Entries tab does not change the month of Overview and Fixed costs, because it can be any range.

## Verification

- `npm run test -w frontend` on the 9 changed or related test files (day-log, share, ledger, fixed-costs, monthly-summary, entry-filters, entry-form, entries, entry-splits): pass. New cases: an empty day and the share page offer earlier merchants and categories, the start month is the current month while the page shows a past one, the Entries default, and the month buttons on Fixed costs.
- Frontend typecheck, ESLint on the changed files, Prettier: pass.
- Headless Chrome with the production build and a fake API, at 390x844 and 1440x900: the day log suggests a merchant of October on an empty day, Entries opens on October from `?month=2026-10`, the Fixed costs buttons move to November and the new form starts in December, no sideways scroll.
- Not run on this PC: the full `npm run check` and the e2e tests (memory limit of the work PC); CI runs them.
