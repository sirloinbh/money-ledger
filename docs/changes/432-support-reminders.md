# 432 Remind the owner of expected government support payments

- Database: migration `065_support_reminders.sql` adds `ledger_support_reminders` (name, expected month of the year 1 to 12, optional amount in whole won, note, active flag). The table is in the backup rules as entered data.
- Backend (`backend/src/ledger/support-reminders.ts`, also in `openapi.ts`): `GET /api/ledger/support/reminders?year=`, `POST`, `PUT /:id` and `DELETE /:id`. For a year each reminder has a state: `paid` when a deposit marked as support (#431) with the same program name (ignoring letter case) is dated in that year (its total is returned as `paidAmount`), otherwise `missed` after its month, `due` in its month and `upcoming` before it; an inactive reminder is `inactive`. The state uses the service date (Asia/Seoul).
- Screen (`frontend/src/support-reminders.tsx`, shown in the Government support section): the list with each state, Turn off or on, Delete, and a form to add a reminder (name, month, optional amount).
- Tests: `backend/test/support-reminders.integration.test.ts` (state rules, validation, add, change, delete, paid from a marked deposit, other years), `frontend/src/support.test.tsx`.
- Browser check (390x844 and 1440x900, lane DB, real API): marked a deposit, added a reminder named like the program and saw it turn Paid with the amount; no horizontal overflow at either size.
- Limit: a reminder covers one month a year and is paid by any marked deposit of that year with the same program name, not only one in its month.
- Part of the #394 build (epic #388, option B). No API key is needed.
