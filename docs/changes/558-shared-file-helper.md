# Use the shared upload and CSV helper (#558)

## What changed

- The entries CSV escapes fields with `csvCell` from `backend/src/standard/files.ts`; the output is the same, and the import still removes the apostrophe.
- Receipt photos are checked by content with `checkUpload`. The card file import refuses bytes that are clearly a picture or a PDF before reading them; it accepts everything else it accepted before.

## Tests

`backend/test/card-import-upload.test.ts`; the entry CSV and photo tests are unchanged.
