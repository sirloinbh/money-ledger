# #389 Loans that record interest and repayments every month

- Issue: https://github.com/sirloinbh/money-ledger/issues/389
- Branch: `feat/389-loans`

## Changes

- `database/migrations/060_loans.sql`: tables `ledger_loans` and `ledger_loan_runs`, the SQL function `loan_installment` (numeric math, round half away from zero), and the default expense category Loan interest (stored in Korean like the other defaults).
- `backend/src/ledger/loans.ts`: `/api/ledger/loans` (list with the schedule of the months left, create, change name/rate/day/category, delete, generate, and `PUT /:id/months/:month` for the real amounts of the latest month). Three repayment types: equal payment, equal principal, interest only; the last month repays what is left.
- Each due month adds an expense entry for the interest on the payment day (a day past the month's end means the last day) and lowers the debt asset by the principal part (never below 0). A month is added once, skipped months included, even when its entry is deleted later. A 0% loan adds no entries.
- `addDueFixedCosts` (the app on open and the daily job) also adds the due loan months, so no new call or job step is needed; reports wait for it as they do for fixed costs.
- `frontend/src/loans.tsx`: the Loans section in the Fixed costs tab (schedule, balance, add, edit, correct the latest month, remove).
- Backup lists both tables; the OpenAPI document and the openapi test mounts are updated; the budget, fixed-cost and category-label tests know the new migration and category.

## Decisions

- The first payment month is this month or later (up to 12 months ahead): a loan that already runs is registered with what is owed now and the months left, so the debt asset is never reduced twice for past months.
- Only the latest month can be corrected; later months are computed from its balance. A rate change applies to months added after it.
- Removing a loan keeps the entries it added and leaves the debt asset as it is.

## Verification

- `backend/test/loans.integration.test.ts` (12 subtests, each repayment type, month ends, skipped months, concurrent opens, correction, rate change, validation).
- Browser check of the Fixed costs tab at 390x844 and 1440x900: no horizontal scroll, the loan and its schedule show.
