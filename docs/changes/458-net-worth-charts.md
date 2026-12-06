# #458 Net worth as an area chart with a zoom range, allocation as a donut, a sparkline per asset type

- Issue: https://github.com/sirloinbh/money-ledger/issues/458
- Branch: `feat/458-networth-charts`

## Changes

- `frontend/src/net-worth-chart.tsx` (still lazy-loaded): net worth is a line over two areas, assets and liabilities, on the same real-time axis (days without a save keep their width). The three differ by line dash as well as colour, with a legend; the value axis includes zero.
- `frontend/src/net-worth-history.tsx`: the period buttons (1 month, 3 months, 1 year, All) stay as the quick chips. New `Zoom from` and `Zoom to` lists of the saved days narrow the chart and the table together; a status line says how many days are shown and how net worth changed across them; `Reset zoom` and changing the period clear it. The two lists work with a keyboard and a phone; the kit's bar brush was not used because it sums its bars, which means nothing for a net worth.
- `frontend/src/asset-allocation-chart.tsx` (still lazy-loaded): the horizontal bars are the kit `DonutChart` (total in the middle, a legend with every slice's amount and share, marker shapes), with the largest slice named above it. The table under it is unchanged and keeps every asset, including 0 won ones and amounts too large to show.
- Sparklines: each asset type heading in the list shows its total (from the allocation) and a sparkline of its recent values (`type-trends.ts`, 3 months, the same read as the net worth card, so the page asks once). A type with fewer than two saved days has the total only.
- `database/migrations/067_net_worth_by_type.sql`: `net_worth_snapshots.by_type` (jsonb object, default `{}`), the asset total of each type that day. Additive and safe to re-run; the backup covers it as a column of an already backed-up table. `backend/src/portfolio/net-worth.ts` fills it in the same REPEATABLE READ transaction as the totals; GET returns it as `types` on each snapshot. Days saved before this have `{}`, so a sparkline fills in as days are saved from now on.
- Tests: `net-worth-history.test.tsx` (zoom, reset, period clears it), `net-worth-chart.test.tsx`, `asset-allocation-chart.test.tsx` and `asset-allocation.test.tsx` (donut label and legend), `asset-list.test.tsx` and `type-trends.test.ts` (sparkline), `net-worth.integration.test.ts` (types kept and adding up to the assets).

## Notes

- The sparklines are empty until two days with types are saved (the app saves once a day).
- Needs a visual check in a browser: area stacking, the donut at 320px, the sparkline beside the total.
