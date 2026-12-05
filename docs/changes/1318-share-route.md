# project-standards#1318 The /share route (phone share sheet)

Part of project-standards#1318 and epic #1301. `features.shareTarget` is on for money-ledger (project-standards#1484), so the manifest declares a POST `share_target`, the managed `sw.js` keeps what was shared in IndexedDB and redirects to `/share?id=...`, and `frontend/src/lib/share-target.ts` reads it.

## Changes

- `frontend/src/share.tsx`: the `/share` page. It calls `readShare(window.location.search)` once (the call is kept in a ref, so a double effect cannot take the share twice) and shows:
  - the payment form (`EntryForm`) with the memo prefilled from `combined`; the amount stays empty,
  - the first shared JPEG or PNG up to 8 MB as the receipt photo, with a checkbox to leave it off,
  - a notice when the worker could not read the share (`failed`) or when images were left out (`skipped`, plus images of another type, over 8 MB or beyond the first),
  - after saving, "Expense ₩X recorded with the receipt photo". If only the photo fails, the payment stays and the message says so (the Receipts button can attach it later).
  - Nothing is written before Save. A share that is gone (reload, older than an hour) says so.
- `frontend/src/receipt-photo-api.ts`: `requestBytes`, the photo types and size limit, moved out of `receipt-photos.tsx` so both screens use them.
- `frontend/src/app.tsx`, `pages.tsx`: the lazy `/share` route; it is not in the menu.
- `frontend/src/share.test.tsx`: seven tests with the share and the API faked.

## Not covered

- The real share sheet needs an installed PWA on Android and an active service worker; that check is a user step (project-standards docs/share-target.md). A Playwright test of a photo share is not added: the worker is only reachable through a real POST from the OS share sheet, which Playwright cannot start.
- The nginx single-page fallback must not answer `POST /share`: only the service worker handles it.

## Verification

- Format, lint, typecheck pass; the `/share` tests, receipt photo tests and app tests pass. CI runs the full suite.
