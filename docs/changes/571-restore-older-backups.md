# Let restore accept older backups and a database with saved settings (#571)

Issue: https://github.com/sirloinbh/money-ledger/issues/571

## What changed

- `backend/src/backup.ts`: a restore names only the columns the file has. A backup made before a `NOT NULL DEFAULT` column was added (for example `net_worth_snapshots.by_type`, 067) restores, and the rows get the default. Before, the missing column was inserted as NULL and the restore answered 422.
- `user_settings` moved from the entered to the replaceable tables, so settings saved in the first-run guide no longer make the database count as non-empty (409). The file's settings replace them.
- Chose to keep the just-chosen settings when the file has none (a file from before that table), because clearing them would only bring the guide back.

## Tests

- `backend/test/backup.integration.test.ts`: a file without `by_type` restores with `{}`; a restore after `PUT /api/settings` succeeds with the file's settings; a file without settings keeps the chosen ones.

## Verification

- Local: format, lint and typecheck. The local machine has no test database, so the integration tests run in CI only.
