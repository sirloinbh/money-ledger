# Net worth history uses the kit DataTable (#504)

The net worth history table lists one row per saved day, so it grows without limit. It now uses the kit `DataTable` from design-system 1.3.0: every column sorts from its heading (`aria-sort`), and a long history is paged (12 rows). The filter box and the Columns list are off because there are only four columns and the dates are already in the chart's period switch.

| File                                      | Change                                                                                      |
| ----------------------------------------- | ------------------------------------------------------------------------------------------- |
| `frontend/src/net-worth-history.tsx`      | `SnapshotTable` renders `DataTable`; the "left out" note stays in the date cell             |
| `frontend/src/net-worth-history.test.tsx` | A sort test; the save-message test picks its status line among the table's row-count status |

The table is still newest first until a heading is clicked. Other money-ledger tables (monthly summary, trend, period totals, asset allocation) are short fixed lists, so they stay plain `Table`.

## Tests

`npm run test -w frontend -- src/net-worth-history.test.tsx`: 12 passed. Lint, format and typecheck pass. Full check and e2e run in CI.
