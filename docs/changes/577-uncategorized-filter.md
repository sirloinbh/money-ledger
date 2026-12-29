# Leave savings deposits out of the Uncategorized filter (#577)

## Problem

A savings deposit is a transfer and never has a category (#390). The classify list left it out, but the Uncategorized filter of the entry list did not: every monthly deposit was listed and counted, could not be given a category, and was missing from the CSV export with the same filter.

## Change

The filter and the classify list now share one rule: no category, and not a transfer. Deposits still show in the entry list without that filter.

## Tests

`savings.integration.test.ts`: `category=none` returns no deposit and a total of 0, and the export with the same filter has only the header.
