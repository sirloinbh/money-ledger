# Receipt photo files go with payslip, settlement and loan entries (#568)

## Problem

A photo can be attached to any entry. The entry's own delete and the card import removed the stored file, but four other paths deleted the entry row only: deleting a payslip, deleting a settlement, saving a settlement whose result becomes 0, and correcting a loan month to ₩0 interest. The file stayed in the private bucket with nothing pointing to it.

## Change

- `photos.ts` has one helper, `deleteEntryRow`: it locks the entry, reads its photo keys and deletes it, inside the caller's transaction. The card import, payslips, settlements and loans all use it, so a new path does not have to remember the photos.
- Each router removes the returned files after the commit with `removeStoredFiles`. A refused or rolled-back request keeps its files.
- The payslip, settlement and loan routers now get the photo storage from `app.ts`.

## Limits

Only photos of an entry deleted from now on are removed. Files that these paths already left in the bucket are not touched: cleaning them up is a separate step that needs the owner's decision.

## Tests

`backend/test/photo-cleanup.integration.test.ts`: each of the four paths leaves only the unrelated entry's file, and a refused loan correction keeps the photo.
