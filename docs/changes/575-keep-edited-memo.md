# Keep an edited note when a card file is imported again (#575)

## Problem

The card import replaced an entry's memo with the generated one whenever the same payment was in a later file. The generated memo of an ordinary payment is empty, so a note typed by hand was erased, and the preview showed only "update".

## Rule

- An import writes the memo only when the stored one is empty or was written by an import: `Installment`, `Installment N months`, `Foreign`, `Foreign USD12.34`, and the Korean texts used before #360 (`할부 N개월`, `해외 …`).
- Any other memo was typed by the person. It is kept, and it does not make the row an update.
- The amount still follows the newer file, as before.

## Limits

A hand-typed note that is exactly one of the generated texts cannot be told apart and still follows the file.

## Tests

`backend/test/card-import.integration.test.ts`: which memos count as generated; a typed note survives the same file and a file with a changed amount, and an old generated memo follows the file.
