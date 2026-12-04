# #469 Use the shared Table and EmptyState

Part of project-standards#1177 (second round). Raw `<table>` markup and one-line empty paragraphs are replaced by the kit components.

## Change

| File                                                                                                                                       | Content                                                                                                                                                                                                       |
| ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `frontend/src/asset-allocation.tsx`, `loans.tsx`, `monthly-summary.tsx`, `monthly-trend.tsx`, `net-worth-history.tsx`, `period-totals.tsx` | `Table`, `TableHeader`, `TableBody`, `TableRow`, `TableHead`, `TableCell` with the same captions; the kit table scrolls sideways in its own labelled region, so the local `overflow-x-auto` wrappers are gone |
| `frontend/src/asset-list.tsx`, `asset-trades.tsx`, `prepaid-usages.tsx`, `receipt-photos.tsx`                                              | `EmptyState` (`headingLevel="h3"`) with the same text                                                                                                                                                         |

## Notes

- Left for later: the Mock trading files (removed in #383), `StatCard` (needs an icon and a footnote the `Total` boxes do not have), `Field`, `Notice` and the charts.
- The tables now have a border, a header background and 12px padding, as in the kit.
