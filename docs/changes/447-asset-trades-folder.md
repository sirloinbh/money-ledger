# #447 Asset trades in a feature folder (last of three PRs)

`asset-trades.tsx` (563 lines) became the folder `asset-trades/`: `model.ts` (types, draft, body parsing), `position-summary.tsx`, `trade-list.tsx`, `asset-trades.tsx` (the form and the save/delete logic) and an `index.ts` keeping the `AssetTrades`, `Trade` and `TradesAnswer` exports. The screen file is 351 lines: the form fields and submit state are one component and were left together to avoid threading a dozen props. Behavior and tests are unchanged.

With this, all five screens named in #447 are split.
