# #456 Entry filters: month picker, quick periods and removable chips

- Issue: https://github.com/sirloinbh/money-ledger/issues/456
- Branch: `feat/456-filters` (stacked on `feat/455-entry-list`)

## Changes

- `frontend/src/entry-filters.tsx`:
  - A month picker (`<input type="month">`, label `Month`) applies a whole month at once and keeps the other filters. It is empty while the period is not a whole month. The Start date and End date fields stay as the date range picker (native date inputs, applied with Apply).
  - Quick period chips `Last 30 days`, `This year`, `All time` (buttons with `aria-pressed`) apply at once. `Previous month`, `This month` and `Next month` are unchanged.
  - Every applied filter (period when it is not this month, kind, category, search) is a removable chip in the list `Applied filters`; removing one applies at once and keeps the others.
  - On a phone the controls are folded behind a `Filters` button (`aria-expanded`, `aria-controls`, shows the number of applied filters). From the `sm` breakpoint the form is always shown.
- `frontend/src/entry-filters-state.ts`: `quickRanges`.
- Tests in `entry-filters.test.tsx`: quick ranges, month picker, quick chip pressed state, chip removal, Filters button.
- Every filter stays in the address with the same parameter names (`from`, `to`, `kind`, `category`, `q`, `page`), so old links work.

## Not in this PR: the selectable table for uncategorized entries (part B)

- The backend already classifies many entries in one request (`POST /api/ledger/entries/classify` with `entryIds`), and `classification/uncategorized.tsx` already has row selection, select all and `Classify N selected` (tested in `classification.test.tsx`). No backend change is needed.
- Not done: turning the list into a table, a bulk action bar with `Set category` and `Create rule`, an `aria-live` selected count, and a no-results state. The kit `DataTable` was not checked for row selection; a follow-up card should decide table versus list.
- No kit month picker or date range picker exists, so the app uses native month and date inputs.

## Notes

- Needs a visual check: the Filters button and the folded form on a phone width, and the chip row wrapping.
