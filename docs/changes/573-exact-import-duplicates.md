# Match import duplicates against split parts and by count (#573)

## Problem

- The CSV export writes a split payment as one row per part, but the import compared rows with whole entries only. Importing the app's own export added the parts of every split payment a second time, without a warning.
- One existing entry flagged every equal row. With one hand-typed ₩4,500 coffee and two ₩4,500 card payments on that day, the default added neither and unticking the box added both.

## Change

The #56 decision stays: likely duplicates are flagged and skipped by default. Only the matching is exact now.

- `backend/src/ledger/entry-csv.ts`: a row matches an entry, a part of a split entry, or the total of a split entry, on date, kind, amount and merchant.
- `entry-csv.ts` and `card-import.ts`: each existing entry flags one row. The first rows of the file are flagged; the rest are new.

## Limits

Equal rows are not told apart by their note: with one existing entry and two equal rows, the first one is flagged. The total is right either way.

## Tests

- `entry-csv.integration.test.ts`: a round trip of an export with a split payment, the total of a split payment, and two equal rows against one entry.
- `card-import.integration.test.ts`: one typed expense and two equal payments, a cancelled one that does not count, and the same file again.
