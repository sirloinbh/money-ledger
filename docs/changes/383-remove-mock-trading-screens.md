# 383 Remove the Mock trading screens from the frontend

Mock trading moves to its own app (epic #382). This is a draft PR and must not merge until that app runs the same screens (project-standards#1229).

- Removed the `/mock-trading` page, its menu item, the Mock trading dashboard card (`loadMock`), the Kakao section of Settings and the files only they used: `mock-*.tsx`, `mock-query.ts`, `daily-pick.tsx`, `return-comparison.tsx`, `security-search.tsx` (no portfolio screen uses it) and their tests.
- The old `/mock-trading` address falls through to the day log (the `*` route). `AppShell` is now named `Ledger, Assets`.
- Kept on purpose: `backup.tsx` text still names mock accounts and Kakao tokens, because the backend still backs up those tables until #384 removes them. The Dashboard overrun banner belongs to #384.
- Needs a card in project-standards: the switcher label in `frontend/src/lib/apps.ts` (managed file) still says `Ledger, Assets, Mock Trading`. The coordinator files it.
- `marketNames` in `quote-format.ts` is no longer exported (only used locally); `signedWon` and the `signedPercent` import left the dashboard.
- Tests: `app.test.tsx` (menu list, `/mock-trading` redirect) and `dashboard.test.tsx` updated.
