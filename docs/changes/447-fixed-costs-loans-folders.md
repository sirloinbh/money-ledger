# #447 Fixed costs and loans in feature folders (first of three PRs)

`fixed-costs.tsx` (670 lines) and `loans.tsx` (656) became the folders `fixed-costs/` and `loans/`: `model.ts` (types, constants, parsing), `manager.tsx` (the screen), `row.tsx`, `form.tsx`, and an `index.ts` that keeps the existing export (`FixedCostManager`, `LoanManager`). No file is over 241 lines.

Behavior, routes, labels and tests are unchanged (the screen tests were not edited). classification, asset-trades and savings follow in later PRs on #447.
