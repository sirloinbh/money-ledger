# #456 Filter entries with a month picker and chips, and classify in bulk from a selectable table

- Issue: https://github.com/sirloinbh/money-ledger/issues/456
- Branch: `feat/456-filters-bulk`

## Changes

- `frontend/src/entry-filters.tsx`:
  - A kit `MonthField` (type `2026-09` or pick from the month list) applies that whole month as soon as a full month is typed. Previous, This month and Next month stay.
  - The two native date inputs are replaced by the kit `DateRangeField` with quick chips (Today, Yesterday, Last 7 days, Last month). The chips fill the form; Apply still sends it. An end before the start is named by the field itself; a half-typed date is refused with `Enter the dates as YYYY-MM-DD`.
  - Applied filters (kind, category, search, and a custom or all-time period) are shown as removable `FilterChip`s in an `Applied filters` list. Removing one applies the rest at once; removing the period goes back to this month. Everything stays in the address as before.
  - On a phone the form is hidden behind a `Filters` button (`aria-expanded`, shows the number of applied filters); from the `sm` breakpoint it is always shown.
- `frontend/src/classification/uncategorized.tsx`: the uncategorized list is the kit `DataTable` with a checkbox column, a filter box, sortable columns and a suggestion column. Selecting rows opens the bulk bar (`N selected`, `Select all N rows`, `Clear selection`) with the category, the save-as-rule checkbox and `Classify N selected`. One request classifies all selected entries. The empty list is an `EmptyState`.
- Tests: `entry-filters.test.tsx` (chips, period chip, month field, quick chip, Filters button), `classification.test.tsx` (table rows, bulk bar count, no-match state).

## Notes

- The "Create rule" bulk action is the existing save-as-rule checkbox of the classify action (same request); there is no separate rule button.
- Needs a visual check on a phone: the Filters button and the bulk bar above the table.
