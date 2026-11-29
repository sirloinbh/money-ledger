# 430 Add a Government support category and a yearly support total

- Database: migration `063_government_support_category.sql` seeds the income category "Government support" (stored with a Korean name like the other defaults; `frontend/src/category-label.ts` shows the English label). A renamed or hidden category stays as the user left it.
- Backend: `backend/src/ledger/support.ts` serves `GET /api/ledger/support/summary?year=` (also in `openapi.ts`): the year total and the 12 monthly totals of income entries in that category, summed in SQL as whole won. `categoryFound: false` says the category was renamed or removed, so nothing is counted.
- Screen: `frontend/src/support.tsx` is a Government support section with a year picker (this year and the two before). It sits in the Ledger Tax tab, below the year-end settlement. #431 to #433 add marking a deposit, reminders and the program lookup to it.
- Tests: `backend/test/support.integration.test.ts`, `frontend/src/support.test.tsx`, plus the tab and label tests.
- Part of the #394 build (epic #388, user decision of 2026-11-30, option B).
