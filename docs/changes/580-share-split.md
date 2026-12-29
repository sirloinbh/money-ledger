# Save the split entered on the Share page (#580)

Issue: https://github.com/sirloinbh/money-ledger/issues/580

## What changed

- `entryRequest` in `frontend/src/entry-model.ts` checks the draft and builds the request body. The entry screen and the `/share` page both use it.
- `/share` sends the parts of a split payment. Before, it always sent `splits: null` and still said the payment was recorded. Parts that do not add up are refused with the same message as on the entry screen.

## Tests

- `frontend/src/share.test.tsx`: a split is sent with its parts; parts that do not add up are refused and nothing is written.

## Verification

- Local: format, lint, typecheck, and `share.test.tsx`, `entry-splits.test.tsx` and `entries.test.tsx` one at a time. CI runs the full suite.
- No screen change, so there is no screenshot.
