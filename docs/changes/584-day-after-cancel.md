# Keep the shown day after cancelling a new entry (#584)

Issue: https://github.com/sirloinbh/money-ledger/issues/584

## What changed

- `frontend/src/entries.tsx`: closing the entry form on the day log resets the draft to the day shown, not to today. Before, "Add entry", cancel, "Add entry" on a past day saved the entry on today.
- The ledger page, which shows no single day, still starts on today.

## Tests

- `frontend/src/entries.test.tsx`: open, cancel and open again on a past day, and the same on the ledger page.

## Verification

- Local: format, lint, typecheck and the related tests. CI runs the full suite. No layout change, so there is no screenshot.
