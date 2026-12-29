# #589 Link category totals and budget rows to their entries

- Issue: <https://github.com/sirloinbh/money-ledger/issues/589>
- Branch: `feat/589-category-entry-links`

## Changes

- `frontend/src/category-entries-link.tsx` (new): a link on a category name that opens the entry list filtered by that category and period. It keeps the month of the period in the address, so the other Ledger tabs stay on it.
- The name is a link in four places: the "Expense by category" table, the budget rows, the spending review, and the top and overspending categories of a report. The period is the month shown, or the dates of the report.
- Uncategorized links to `category=none` with `kind=expense`: uncategorized income is not in the amount.
- No server change. The category filter already finds the entries that have the category in one part of a split. Such an entry is listed with its whole amount, so the listed amounts can add up to more than the category total.

## Verification

- `monthly-summary`, `monthly-summary-chart-error`, `budget-progress` and `reports` tests pass; new tests check the address of the links on each screen. Frontend typecheck, ESLint and Prettier on the changed files pass.
- Headless Chrome with the production build and a fake API, 390x844 and 1440x900: the links of the summary table, the spending review and a weekly report open the Entries tab, the list asks the server for that category and period, and Back returns to the screen. No sideways scroll.
- Not run on this PC: the full `npm run check` and e2e (memory limit); CI runs them.
