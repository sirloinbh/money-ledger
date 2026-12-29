# Ask before a typed entry is dropped (#583)

## Problem

Escape, a press outside the entry sheet and its close button all counted as Cancel, so an accidental touch on a phone lost the amount, the merchant, the note and every part of a split.

## Change

- `frontend/src/entries.tsx` remembers the draft the sheet opened with. When the draft differs from it, Escape, an outside press and the close button open the existing "Discard unsaved changes?" dialog. "Keep editing" goes back to the sheet with everything still typed.
- After "Discard" focus goes to the section title, as after a delete.
- An untouched sheet still closes at once. The date, kind, category and payment method that a saved entry leaves for the next one do not count as typed.
- The Cancel button discards without asking, as before.
- While something is typed, closing the tab or reloading shows the browser's own question (part of the shared `useUnsavedChanges`).

## Choice

Asking was chosen over silently keeping the draft for the next "Add entry": edits and new entries then behave the same, and an old draft never comes back by surprise.

## Tests

`frontend/src/entries.test.tsx`: each of the three ways to close, with a typed and an untouched sheet, the next entry after a save, and a changed edit.

## Browser check (2026-12-29)

Headless Chrome with the built app and a test database, at 390x844 and 1440x900: an outside press closes an untouched sheet at once; with an amount typed it asks, "Keep editing" keeps ₩12,000, and Escape then "Discard" closes the sheet. No horizontal scroll. The first check found that focus fell to the page body after "Discard"; that is fixed.
