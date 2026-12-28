# Remove metadata after the first scan of a JPEG (#569)

## What changed

- The metadata strip now walks the whole JPEG: segments between the scans of a progressive JPEG go through the same filter, and everything after the end of the image is dropped (a motion photo's video, extra pictures).
- The image data itself is copied byte for byte, as before.

## Tests

- `backend/test/photo-strip.test.ts`: data after the end of the image, and a progressive JPEG with segments between its scans.

## Notes

Photos stored before this change are not rewritten. Upload such a photo again to clean it. A progressive JPEG that is cut off or broken between its scans is now refused as damaged; before, it was stored as it was.
