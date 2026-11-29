# 431 Mark an income deposit as government support

- Database: migration `064_support_marks.sql` adds `ledger_support_marks` (one row per entry: the program name and the category the deposit had before; deleting the entry deletes the mark). The table is in the backup rules as entered data.
- Backend (`backend/src/ledger/support.ts`, also in `openapi.ts`): `GET /api/ledger/support/deposits` lists the latest 20 income deposits that are not support yet; `PUT /api/ledger/support/marks/:entryId` (body `{ program }`) moves an income deposit into the Government support category and keeps its old category (marking again only renames the program); `DELETE` undoes it and restores the old category (or none if it is gone). Only income deposits can be marked (409 otherwise). `GET /summary` now also returns the totals by program and the marked deposits of the year.
- Screen (`frontend/src/support.tsx`): a Program name field with a Mark as support button per deposit, the totals by program, and a Remove mark button per marked deposit.
- Tests: `backend/test/support-marks.integration.test.ts`, `frontend/src/support.test.tsx`.
- Limit: a marked deposit that is later moved to another category by editing the entry is no longer counted (the mark stays until the entry is deleted or the mark removed).
- Part of the #394 build (epic #388, option B).
