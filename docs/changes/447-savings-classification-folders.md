# #447 Savings and classification in feature folders (second of three PRs)

`savings.tsx` (522 lines) and `classification.tsx` (572) became the folders `savings/` and `classification/` with a model file, one file per component or hook, and an `index.ts` that keeps the existing exports (`SavingsManager`, `UncategorizedEntries`, `RuleManager`). The largest new file is `classification/uncategorized.tsx` (326 lines; one component). Behavior and tests are unchanged. asset-trades follows.
