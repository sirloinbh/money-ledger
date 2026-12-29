# Keep the entry sheet's error and action bar in view (#608)

## Problem

On a phone the message of a refused save stood above the form in the entry sheet, scrolled out of view, so Save seemed to do nothing. The bar with Cancel and Save stopped 24px above the bottom of the sheet, and form fields showed in the gap.

## Change

- The message shows in the bar, right above Cancel and Save.
- The bar reaches the bottom edge of the sheet and keeps clear of a phone's home indicator.

## Tests

`e2e/entry-sheet.spec.ts` (390x844): after a refused split save the message is fully on screen and the bar ends at the edge of the sheet.
