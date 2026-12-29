# Count failed price and rate fetches as errors (#579)

Issue: https://github.com/sirloinbh/money-ledger/issues/579

## What changed

- `price_fetch_failed`, `price_state_error` and `benchmark_fetch_failed` are logged with `"level":"error"`, the text `deploy/report.sh` counts. Before, an expired key failed every day while the report said `errors=0`.
- Every line of `logPriceEvent` now has a `time`.

## Decisions

- The last hourly run does not throw when the fetch is incomplete. The error lines already make the report fail, and a failed job would report the same cause a second time.
- A ticker Tiingo does not know (`not_found`) is a `warn`: the source works, it is not retried, and with the default limit of 0 errors it would fail the report for a delisted ticker.
- A single failed try counts too, even when the next hour succeeds. Set `REPORT_ERROR_LIMIT` in the server `.env` if that is too sensitive.

## Tests

- `backend/test/fetch-error-log.test.ts` (no database): a failing exchange rate and base rate fetch, and a failure that cannot be recorded, each print a line the report counts, with a time and without the key or a URL.

## Verification

- Local: format, lint, typecheck and `fetch-error-log.test.ts`. The integration tests of the price fetch run in CI only (no test database on this PC).
