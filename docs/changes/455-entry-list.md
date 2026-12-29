# #455 Group the entry list by day, delete with undo, skeletons and empty states

- Issue: https://github.com/sirloinbh/money-ledger/issues/455
- Branch: `feat/455-entry-list` (stacked on `feat/454-entry-sheet`)

## Changes

- `frontend/src/entry-list.tsx`:
  - Rows are grouped by date under a sticky header (below the app header) with that day's income and spending. A savings transfer counts as neither. The row no longer repeats the date.
  - First load: a skeleton list (`SkeletonList`) inside an `aria-busy` region with a screen-reader label `Loading entries`.
  - No result: the kit `EmptyState` `No entries match the filters.` with a `Clear filters` button (every date, no other filter). Without any filter, or on the day log, it says `No entries yet` and has no button.
  - Delete no longer opens a confirm dialog; Edit and Delete stay visible on every row. The page buttons, the dimmed list and `aria-busy` while the next page loads are unchanged.
- `frontend/src/use-undo-delete.ts` (new): a delete hides the row and shows a toast (`Entry deleted`, `Undo`, 5 s). Undo inside that time sends no DELETE. After it the DELETE is sent, one after another when there are several, and the list reloads. Leaving the page (unmount) or `pagehide` sends every pending DELETE at once. A failed DELETE shows the error and the row comes back.
- `frontend/src/entries.tsx`: uses the hook; the focus goes to the section title when a delete starts (without scrolling to it since #586); the count ignores hidden rows; the delete waits for a save in flight.
- `frontend/src/entry-model.ts`: `groupByDay`.
- Tests: `entry-list.test.tsx` (new: grouping, skeleton, empty states, busy, buttons), `entries.test.tsx` (delete hides and sends after the time, Undo sends no DELETE with fake timers, flush on unmount, two deletes in order, focus, delete blocks a save, reload-failure note), `entry-model.test.ts`.

## Not in this PR: swipe actions (kit has no swipe component before 1.4.0)

The installed design-system kit (1.3.0) has no swipe component, so Edit and Delete are buttons on every screen. Swipe is left for the kit upgrade.

## Notes

- A DELETE sent on `pagehide` can still be cancelled by the browser (the request has no `keepalive`); the unmount case is reliable.
- A pending delete is lost only if the tab is killed within the 5 seconds.
- Needs a visual check: the sticky day header under the app header on a phone and on desktop, and the toast position (top-center, the kit default) over the sheet.
