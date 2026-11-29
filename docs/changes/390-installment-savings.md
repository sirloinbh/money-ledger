# #390 Installment savings that record each deposit and the maturity

- Issue: https://github.com/sirloinbh/money-ledger/issues/390
- Branch: `feat/390-installment-savings`

## Changes

- `database/migrations/061_installment_savings.sql`: the entry kind `transfer` (the kind check now allows it, and a transfer has no category), the tables `ledger_savings` and `ledger_savings_runs`, and the SQL function `savings_interest` (numeric math, round half away from zero).
- `backend/src/ledger/savings.ts`: `/api/ledger/savings` (list, create, change name and deposit day, delete, generate). Each due month adds a `transfer` entry on the deposit day (a day past the month's end means the last day) and raises the cash asset by the deposit, once per month even when the entry is deleted later. A month after the last deposit the account matures: the interest is added to the cash asset and recorded once as interest income (`portfolio_income`, #295), and the account is finished.
- Interest: simple = monthly x rate x n(n+1)/2 / 12; compound (monthly) = the future value of the deposits minus what was paid in.
- `addDueFixedCosts` (the app on open and the daily job) also adds due savings, so no new call or job step is needed.
- Summaries, reports, budgets, trends and periods only add up income and expense, so a transfer is skipped without a change. Places that would have counted it are fixed: the surplus of a savings goal, the uncategorized list and the suggestions (a transfer has no category by design), and the CSV export (a transfer is not income or expense and could not be imported back). Search labels it Transfer. `PUT /api/ledger/entries/:id` refuses a transfer (409); deleting one is allowed.
- `frontend/src/savings.tsx`: the Installment savings section in the Fixed costs tab (deposits made, balance, next deposit, maturity date, expected or paid interest, the goals that use the asset, add, edit, remove). The entry list shows a transfer with a Transfer badge, no sign and no Edit button.
- Backup lists both tables; OpenAPI is regenerated.

## Decisions

- User decision (2026-11-29, recorded on #390): each deposit is a ledger entry of the new kind `transfer`; the deposit also raises the savings cash asset.
- Maturity date is the deposit day of the month after the last deposit. The first deposit month is this month or later (an account that already runs is registered for the months left), as for loans (#389).
- Interest is paid before tax (no withholding is recorded); the user can edit the income record on the Investment income screen.
- Removing an account keeps its entries, the interest income and the cash asset. Deleting a deposit entry does not lower the asset (as with fixed costs).

## Verification

- `backend/test/savings.integration.test.ts` (10 subtests: deposits, skipped months, month ends, concurrent opens, summary skips transfers, uncategorized list, edit refusal, CSV export, simple and compound maturity, 0%, goals, validation).
- Browser check of the Fixed costs and Entries tabs at 390x844 and 1440x900: no horizontal scroll.
