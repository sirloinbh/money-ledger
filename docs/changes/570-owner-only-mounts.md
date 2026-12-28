# The single-owner routes are guarded at their mounts (#570)

## What changed

- `ownerOnly(access)` in `backend/src/user-scope.ts` is mounted on `/api/kakao`, `/api/level` and `/api/backup/restore`, so the check and the route match the same requests. It replaces the path-prefix list in `userScope`.
- The backup download stays open to every user (it holds the caller's rows); the file of anyone but the owner has no Level tables.

## Still open before a second user is admitted

- A per-user restore: the whole-database restore stays the owner's alone.
- A `user_id` on the Level tables (central module, `backend/src/standard/level.ts`).

## Tests

`backend/test/user-scope.test.ts` (runs without a database) and `user-scope.integration.test.ts` (needs `TEST_DATABASE_URL`, runs in CI).
