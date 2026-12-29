# Receipt photos on entries (#300)

Part of epic #286 (ledger reconciliation and entry detail). Issue: <https://github.com/sirloinbh/money-ledger/issues/300>.

## Purpose

A receipt shows what a payment was for, but there was nowhere to keep it. An entry can now hold up to 5 receipt photos that are viewed and deleted from the entry list.

## Decisions (user, 2026-11-26, issue comment)

- Storage: a private S3 bucket in `sirloinbh/shared-aws-infrastructure` (the Terraform PR is lane-3's; its apply is the user's step).
- The full backup (#298) includes the photos.

## Changes

| Area     | Change                                                                                                                                                                                                                                                                                                                                            |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Database | `057_entry_photos.sql`: table `ledger_entry_photos` (entry, storage key, JPEG/PNG type, size). Deleting an entry deletes its rows. The number is rechecked at the final sync with main.                                                                                                                                                           |
| Storage  | `storage.ts`: the `ObjectStorage` interface (put, get, delete) with an in-memory fake. `storage-s3.ts`: the S3 client (`@aws-sdk/client-s3`, installed with `--ignore-scripts`), bucket name from `PHOTO_BUCKET`. Unset: photos are off.                                                                                                          |
| Backend  | `ledger/photos.ts`: `GET/POST /api/ledger/entries/:entryId/photos`, `GET/DELETE .../photos/:photoId`. `ledger/photo-strip.ts` removes metadata. Deleting an entry also removes its files (a hook before the entry's DELETE route).                                                                                                                |
| Backup   | `ledger_entry_photos` is an entered table. The backup file gets a `photos` map (storage key to base64 bytes). Export refuses (not a silent partial file) when photos exist but storage is off or a file is missing. Restore writes the files before the commit and removes them again if the restore fails. The restore body limit is now 400 MB. |
| Frontend | `receipt-photos.tsx`: a "Receipts" button on each entry row opens the photos with attach, thumbnails and delete.                                                                                                                                                                                                                                  |
| OpenAPI  | The four routes.                                                                                                                                                                                                                                                                                                                                  |

## Behavior

- Only JPEG and PNG are accepted (checked by the file's first bytes, not the name or header), up to 8 MB, 5 per entry.
- **Metadata removal:** the file is rewritten without EXIF (GPS, device, time), XMP, comments and PNG text/time chunks; the server does not re-encode the pixels (the browser makes large photos smaller before the upload, see #591 below). For a JPEG the orientation is the one EXIF fact kept, in a tiny segment holding nothing else, so a sideways phone photo still shows upright.
- Photos are served only through the API behind the sign-in with `Cache-Control: private, no-cache` and an ETag (#629); there is no public or signed URL.
- A photo is looked up by entry and photo id together, so a guessed id under another entry is a 404.
- Backup decision: the photos are embedded in the backup JSON (base64) instead of turning the backup into a tar archive. This keeps one file and the existing restore path (empty database only); the cost is size (about 4/3 of the photos). Restore checks each embedded file is a JPEG or PNG matching its row.

## User steps

- Apply lane-3's Terraform PR in shared-aws-infrastructure (the bucket and the access key's permissions).
- Put `PHOTO_BUCKET`, `AWS_REGION`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` in the server `.env`.

## Verification

- `backend/test/photo-strip.test.ts` (5 tests): EXIF/XMP/comment removal with orientation kept, upright JPEG with no EXIF, PNG text/EXIF/time removal, refusal of non-images and truncated files, the storage fake.
- `backend/test/photos.integration.test.ts` on the lane test DB (port 15492): attach/list/view/delete with the stored file free of GPS, wrong entry 404, non-image/empty/oversize/unknown entry refusals, sixth photo 409, backup round trip (files in the backup, entry delete removes files, restore brings them back), 503 without storage.
- `frontend/src/receipt-photos.test.tsx` (4 tests).
- Browser (Playwright, lane-2 ports 3192/5292, lane test DB, in-memory photo storage): at 390x844 and 1440x900 the "Receipts" button opened the panel, attaching a PNG through the file input showed its thumbnail (the image loaded, 200 px natural width, 112 px shown), no horizontal overflow at either size, buttons 32 px tall.
- `openapi.test.ts` and `docs/openapi.json` updated for the four routes; the photo router is listed in the mounts of the route test.
- `npm run check`: see the PR.

## Limits

- The real S3 client is not exercised by tests (no bucket yet); the interface and fake are. The first real upload happens after the user's apply.
- No photo editing or re-ordering; delete and attach again.
- HEIC is not accepted; phones usually convert to JPEG when a file is chosen in a browser.

## #591 Smaller photos that the browser keeps

Issue: <https://github.com/sirloinbh/money-ledger/issues/591>. Branch: `feat/591-receipt-photo-size`.

- **Problem:** each 112 px preview downloaded the original photo, up to 8 MB, every time the receipts were opened.
- **Smaller before the upload:** `frontend/src/shrink-photo.ts` draws a photo with a long edge over 2000 px onto a smaller canvas and sends that as a JPEG (quality 0.85). The short edge stays at 1000 px or more, so a tall screenshot of a long receipt stays readable. Small photos, and photos the browser cannot read, are sent as they are. The receipts panel and the share page both use it. The server still removes the metadata.
- **The 8 MB limit is for the file that is sent**, so the receipts panel now takes a larger original when its smaller copy fits. The share page still leaves out a shared photo over 8 MB before it is shown.
- **Kept by the browser:** first as `private, max-age=604800, immutable` (7 days), which showed the copy without asking, also after a sign-out. Replaced by #629 below.
- Photos stored before this change keep their size; they are only kept by the browser.

Verification:

- `shrink-photo.test.ts` (new), `receipt-photos.test.tsx`, `share.test.tsx`: pass. Frontend and backend typecheck, ESLint on the changed files, Prettier: pass.
- `photos.integration.test.ts` checks the header and that a 404 is not kept. It needs a database, which this PC did not have running: CI runs it.
- Headless Chrome with the production build and a fake API that sends the same header, 390x844 and 1440x900: a 4000x3000 JPEG of 3.9 MB was stored as 2000x1500 and 0.9 MB. After closing and opening the panel and reloading the page there was still one photo request. No sideways scroll.
- Not run on this PC: the full `npm run check` and e2e (memory limit); CI runs them.

## #629 Ask the server before showing a kept photo

Issue: <https://github.com/sirloinbh/money-ledger/issues/629>. Branch: `fix/629-photo-revalidate`.

- A receipt is private, so the browser must not show its copy after a sign-out. Photos are now served with `private, no-cache` and an ETag: the browser keeps the file but asks before every use. The sign-in is checked each time, so a signed-out browser gets 401, and a deleted photo is a 404.
- The ETag is a hash of the storage key. The file under a key never changes, so an unchanged photo is a 304 that does not read the storage or send the photo.
- Limit: a photo viewed while the 7 day cache was live (from the deploy of #591 on 2026-12-30 until the deploy of this change) keeps its old copy in that browser for up to 7 days. Clearing the cached files of the browser removes it.

Verification:

- `photo-cache.test.ts` (no database): a second view is a 304 with no body and no storage read; without a session, or with a bad one, the same request with a matching ETag is a 401.
- `photos.integration.test.ts` also checks the header and the 304 against the real database. CI runs it; it was not run on this PC.
- Headless Chrome against the real app code with a fake database and sign-in: first view 200, second view 304 with 0 bytes and the photo shown; after the session cookie was removed the photo was not shown and its address answered 401.
- Not run on this PC: the full `npm run check` and e2e (memory limit); CI runs them.
