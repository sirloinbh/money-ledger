# #449 Decimal patterns in the shared contract

## Purpose

The digit limits of quantities, foreign amounts, exchange rates, yearly rates and won digits were copied as regular expressions into 14 files (API schemas, CSV import, screens). They now come from one place.

## Changes

- `shared/contract.ts` (copied to `backend/src/contract.ts` with `npm run contract:sync`): `QUANTITY_PATTERN`, `FOREIGN_AMOUNT_PATTERN`, `FX_RATE_PATTERN`, `RATE_PATTERN`, `WON_DIGITS_PATTERN`, built by a private `decimalPattern(whole, fraction)`.
- Backend schemas (`asset-schema`, `trades`, `income`, `loans`, `savings`, `entry-csv`) and frontend screens (`asset-model`, `asset-trades`, `investment-income`, `loans`, `savings`, `format`) use them. The accepted inputs and messages do not change.
- `backend/test/contract.test.ts`: boundary tests for each pattern.

## Verification

See the PR for the commands and results.
