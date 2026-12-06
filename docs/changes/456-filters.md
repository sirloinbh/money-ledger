# #456 Entry filters (part A): month picker, quick periods and removable chips

- Issue: https://github.com/sirloinbh/money-ledger/issues/456
- Branch: `feat/456-filters`

## What changed

- `frontend/src/entry-filters.tsx`
  - A native month picker labelled "Month" (`<input type="month">`) applies a whole month at once and keeps kind, category and search. It is empty when the period is not exactly one month.
  - Quick period buttons ("Last 30 days", "This year", "All time") with `aria-pressed`; they apply at once and keep the other filters.
  - Applied filters are shown as removable chips in a list labelled "Applied filters": the period (only when it is not the current month), kind, category and search. Each remove button is named like "Remove filter Expense" and applies at once, keeping the other filters.
  - On a phone the form is folded behind a "Filters" button (shows the applied count, `aria-expanded`, `aria-controls`). The form has the `hidden` class when folded and `sm:grid` so it is always shown from the sm breakpoint.
  - The Previous/This/Next month buttons, Start date, End date, Apply and Reset are unchanged.
- `frontend/src/entry-filters-state.ts`: new `quickRanges(today)` and `wholeMonth(period)`.
- The URL parameter names (`from`, `to`, `kind`, `category`, `q`, `page`) are unchanged, so old links work.
- Only kit pieces are composed (`ui/button`, `ui/badge`, `ui/input`, icons); no managed file was edited.

## Tests

`frontend/src/entry-filters.test.tsx`: quick ranges, month picker, pressed state, chip removal, Filters button (30 tests).
One existing assertion was wrapped in `vi.waitFor` because it raced the list request.
Also run: entries (33), ledger (9), entry-list (6), day-log (4); typecheck, eslint and prettier are clean.

## Needs a visual check

Phone layout of the month picker, quick buttons, chips and the Filters button; the form folding below the sm breakpoint.
