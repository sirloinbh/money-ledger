# Purge expired idempotency keys (project-standards#1471)

`backend/src/server.ts` calls `schedulePurge(pool)` from the managed `standard/idempotency.ts`: it deletes the expired rows of `idempotency_keys` at start and every 6 hours, so the table does not grow without end (follow-up of #446). A DB integration test checks that `purgeExpiredKeys` deletes an expired answer and keeps a live one.
