# #454 Add an entry from a bottom sheet

- Issue: https://github.com/sirloinbh/money-ledger/issues/454
- Branch: `feat/454-entry-sheet`

## Changes

- `frontend/src/entry-form.tsx`: with `presentation="sheet"` the form opens in `ResponsiveModal` (a bottom sheet on phones, a dialog from 640px) instead of the inline card. The share page keeps `presentation="page"` (inline card, unchanged labels).
  - Amount: shown with thousands separators while typing (`12000` is shown as `12,000`) and as won below the field. The draft and the API payload keep plain digits; text that is not digits and commas is shown and kept as typed, so it is still refused.
  - Date: `Today`, `Yesterday` and `Pick a date` chips above the date field (`ToggleChips`). The chip that matches the date is marked; `Pick a date` focuses the date field and opens its picker where the browser allows it.
  - Category: a `Recent` group (up to 5 visible categories of the newest listed entries) comes first in the native select, then `All categories`. The group is left out when there are no recent categories.
  - Save and Cancel are the footer of the sheet, pinned to the bottom edge (sticky), so Save is always in view. A new entry's button says `Save`, an edit's says `Save changes`.
  - The split section is a `Disclosure` (open when the split is made, collapsible).
  - The sheet has its own notice (the page notice is covered by the overlay); a new sheet focuses the amount, an edit focuses the date.
- `frontend/src/entry-model.ts`: `maskAmount`, `unmaskAmount`, `dayBefore`, `recentCategories`. `parseAmount` is unchanged (it already strips commas).
- `frontend/src/entries.tsx`: an `Add entry` button on the Ledger page and the day log opens the sheet; editing opens it too. The sheet closes after a save or Cancel and the draft keeps the date and kind.
- Tests: `entry-form.test.tsx` (new), `entry-model.test.ts`, and the entries, split and filter tests now open the sheet first.

## Notes

- Recent categories come from the entries listed on the current page (on the day log: that day), not from a separate request.
- Typing in the middle of the amount can move the caret to the end after a separator is inserted.
- Needs a visual check on a 360px phone: Save stays in view with the keyboard open, and the sticky footer has no gap at the bottom edge.
