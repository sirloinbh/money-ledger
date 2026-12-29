# Count only stocks in the overseas tax estimate (#576)

## Problem

The estimate added up every sale in dollars. A coin or another asset of the type "other" can have dollar trades too, so its loss lowered the tax on stocks: a stock gain of ₩10,000,000 and a coin loss of ₩6,000,000 showed ₩330,000 instead of ₩1,650,000. The year comes from the trade date while the rule uses the settlement date, which was written nowhere.

## Change

- The overseas and the domestic gain count stocks only. The answer of `GET /api/portfolio/income` has a new `gains.otherKrw` for the rest.
- The screen shows that figure as "Other assets (not in the tax estimate)" when it is not zero. The sales list still shows every sale.
- `docs/investment-tax.md` and the estimate card name the trade date difference for sales in the last days of December.

## Tests

`portfolio-income.integration.test.ts` runs the example above; `investment-income.test.tsx` checks the separate figure and the note.
