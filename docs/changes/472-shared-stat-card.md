# #472 Use the shared StatCard for the month totals

Part of project-standards#1177 (second round, owner decision: keep the kit, give the boxes an icon and a footnote).

## Change

| File                                    | Content                                                                                                                                                                                           |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `frontend/src/monthly-summary.tsx`      | The local `Total` boxes become `StatCard` (icon, footnote). Icons are one-off `lucide-react` icons (TrendingUp, TrendingDown, Scale) because the shared icon map has no income or balance meaning |
| `frontend/src/monthly-summary.test.tsx` | The helper reads the value from `data-slot="stat-value"` instead of a `dd`                                                                                                                        |
