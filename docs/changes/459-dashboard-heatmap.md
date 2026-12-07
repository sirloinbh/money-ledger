# #459 Dashboard spending heatmap, 12 weeks bars, bento layout, skeletons

- Issue: https://github.com/sirloinbh/money-ledger/issues/459
- Branch: `feat/459-dashboard-heatmap`

## Changes

- `spending-calendar.tsx`, `spending-heatmap.ts`: the "This month" card shows the kit `Heatmap` of daily expense for the month (data from `/api/ledger/periods`, one request). The four shades are cut from the month's own non-zero amounts, so the day with the most spending always gets the darkest shade. Each square has a text label with its amount, the busiest day is named in text under the grid, and a day opens the Day log (`/?date=`).
- `twelve-weeks-chart.tsx`: the 12 weeks view starts with the kit `BarChart` of weekly expense with a band at the average and an "Average: ₩X a week" line. The table of rows stays under it.
- `dashboard.tsx`: the three cards sit in the kit `BentoGrid` (This month large, Net worth and Mock trading wide). While a card loads it shows skeleton lines (with a hidden "Loading" status for screen readers) instead of the word. The new-report banner was already above the grid.
- Tests: `dashboard.test.tsx` (heatmap labels, busiest day, 30 days as buttons), `week.test.tsx` (12 weeks chart average), `spending-heatmap.test.ts` (bands, top day).

## Not done

- The Mock trading card stays until #383 lands.
- A heatmap of the Week view was not added: the issue names the month.
- Needs a visual check in a browser: bento spans at 640 and 1024px, the heatmap at 320px.
