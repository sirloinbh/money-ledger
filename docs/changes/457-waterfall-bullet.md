# #457 Show the month as a waterfall from income to what is left, and budgets as bullet bars

- Issue: https://github.com/sirloinbh/money-ledger/issues/457
- Branch: `feat/457-waterfall`

## Changes

- `backend/src/ledger/summary.ts`: GET `/api/ledger/summary` also returns
  - `flow`: `income`, `fixedCosts` (expense entries added by fixed costs), `loans` (the interest entries of loans), `savings` (installment savings deposits, kind `transfer`), `otherSpending` (the expense that fixed costs and loans did not add, never negative) and `leftOver` = income − fixedCosts − loans − savings − otherSpending. Savings are not spending (2026-11-29 decision), so `leftOver` is the balance minus the savings.
  - `previous`: income, expense and balance of the month before, for the change on the cards.
  - All sums are in SQL (bigint/numeric). `flowOf` is a pure function with a unit test.
- `frontend/src/monthly-summary.tsx`: the three totals are `KpiCard`s with the change from last month (amount, percent of last month, direction word and arrow; more income and balance are good, more expense is not). A new card `Where the money went` has the waterfall (lazy-loaded like the share chart, in `waterfall-chart.tsx`) and a table with every step and the running total.
- `frontend/src/waterfall-model.ts`: the steps (start and end of each bar), shared by the chart and the table. `summary-change.ts`: the change text.
- `frontend/src/waterfall-chart.tsx`: stacked bars, one image with a text label that names every amount; the values are in the table. The kit has no waterfall component yet, so it lives in the app, like the category chart.
- `frontend/src/budget-bullet.tsx`: each budget is a bullet bar: the bar is what was spent, the line is the budget, the track runs 12% past the larger of the two. The over/reached state still comes from the server's `status` and is written in words with an icon.
- Tests: `summary.integration.test.ts` (flow and previous against the database: fixed cost, loan interest, savings and other spending of June, a fixed cost run of May left out, steps add up), `summary.test.ts` (flowOf), `waterfall-model.test.ts` (steps add up to left over), `summary-change.test.ts`, `waterfall-chart.test.tsx`, `monthly-summary.test.tsx`, `budget-progress.test.tsx`.

## Notes

- Loans: only the interest is an entry, so "Loan interest" is the loan step; the principal part lowers a debt asset and is not money spent.
- A deduction step that crosses zero is drawn up to the zero line only; the table has the exact running total. A negative left over is a bar that goes down.
- The new fields are optional on the screen, so a page loaded before a deploy does not break.
- Needs a visual check in a browser (bar positions, labels at 320px).
