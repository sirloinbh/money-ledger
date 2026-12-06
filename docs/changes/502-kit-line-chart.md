# Monthly trend uses the kit LineChart (#502)

The monthly trend (#41) drew its three lines with recharts. Design-system 1.3.0 delivers a kit `LineChart` with several series, a legend, a tooltip and a table for screen readers, so `trend-chart.tsx` now wraps it and the recharts code, the custom tooltip and the custom legend are gone from this file.

| File                                | Change                                                                                                                               |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `frontend/src/trend-chart.tsx`      | `TrendChart` maps `trendSeries` to kit `series` and formats values with `formatWon`; same props, so `monthly-trend.tsx` is unchanged |
| `frontend/src/trend-chart.test.tsx` | Checks the figure caption, the legend order, the chart table and the empty state                                                     |

The axis now starts at 0 or the lowest balance and the labels read `26.11`. The "View as table" table under the chart stays (newest first, KRW columns). Recharts stays for the net worth, allocation, category and mock charts: the net worth axis is real time, and the share charts are not line charts.

## Tests

`npm run test -w frontend -- src/trend-chart.test.tsx src/monthly-trend.test.tsx`: 11 passed. Lint, format and typecheck pass.
