# Bottom tab bar on phones with the rest under More (#453)

## Purpose

On a phone every page change took two taps: open the menu, then pick a page. The Day log, Ledger, Asset portfolio and Reports are now one tap away.

## Changes

| File                                                    | Change                                                                                                                                                                                                                                                                |
| ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `frontend/src/app.tsx`                                  | `navigation="adaptive"` (design-system 1.3.0): a bottom tab bar under 768px, a rail from md, the sidebar from xl. The menu order puts Day log, Ledger, Asset portfolio and Reports first; Goals, Mock trading, Dashboard, Level and Settings open from the More sheet |
| `frontend/src/test/nav.ts`, `frontend/src/app.test.tsx` | The shell renders three "Main menu" landmarks, so tests use the full sidebar                                                                                                                                                                                          |
| `e2e/bottom-tab-bar.spec.ts`                            | At 360px the bar has four links and More, marks the current page, and More lists the rest                                                                                                                                                                             |

## Notes

- The More menu is the kit's side sheet; the kit has no bottom-sheet navigation. The bar clears the safe-area inset itself, and the page footer keeps room above it. The same pattern as workout-memo#583.
- Mock trading stays under More until #383 removes it.

## Verification

- Frontend unit tests for the app shell and routing; e2e runs in CI.
