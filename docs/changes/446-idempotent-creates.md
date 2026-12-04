# Idempotent creates (#446)

Part of the "Raise the engineering level" epic (project-standards#1329). Uses the shared module (project-standards#1466, docs/idempotency.md): the managed `backend/src/standard/idempotency.ts` (`features.idempotency`) and the synced `frontend/src/lib/retry-keys.ts`.

- `database/migrations/066_idempotency_keys.sql`: the shared `idempotency_keys` table (`backend/test/idempotency.test.ts` checks the file holds `IDEMPOTENCY_SQL` unchanged).
- `backend/src/app.ts`: `idempotent(pool)` in front of the entries, loans, savings, payslips and assets routers (assets includes the trades). Only a POST with an `Idempotency-Key` header is touched; without it a route behaves as before.
- `frontend/src/lib/create-key.ts`: `useCreateKey` on `createRetryKeys`; one key per path and body, renewed after a write succeeds. The entries, loans, savings and payslips screens wrap their write mutation with it (`keyed` adds the header to a create and leaves PUT, PATCH and DELETE alone); the asset and trade forms send it on their create.
- `backend/src/openapi.ts` documents the header on the six create operations (409 and 422 added); `docs/openapi.json` is regenerated.
- Tests: `backend/test/idempotency.integration.test.ts` (an entry sent twice with one key is one row with the same answer; another body is 422; a new key and no key still add entries; needs the database, so CI runs it), the migration test, and a hook test.

Not done: the other 30-odd POST routes (fixed costs, categories, rules, the mock-trading routes with their own request key and so on) are not wrapped; they can take `once` the same way. The nightly `purgeExpiredKeys` call is not added yet (an expired key is replaced when it comes back).
