# Undo a split in the same transaction as the entry update (#567)

Issue: https://github.com/sirloinbh/money-ledger/issues/567

## What changed

- `PUT /api/ledger/entries/:id` deleted the parts of a split before it checked the category, so a refused save (400 or 409) still lost them. The entry lock, the category check, the update and the removal of the parts now run in one transaction, with the removal last.
- The answers (400, 404, 409 and their messages) are unchanged.

## Tests

- `backend/test/entry-splits.integration.test.ts`: undoing a split with an unknown, wrong-kind or hidden category answers 400, and the entry and its parts stay as they were.
- `backend/test/entries.test.ts`: the same rule without a database: a refused undo rolls back and never sends the DELETE.

## Verification

- Local: format, lint, typecheck and `entries.test.ts` pass. The local machine has no test database, so the integration tests run in CI only.
