# #448 SQL of the loans routes moved to loans-store.ts (second step)

`backend/src/ledger/loans.ts` (542 lines) no longer runs queries. Every statement moved verbatim into `loans-store.ts` as a named function with explicit columns: the payment plan query on `loan_installment`, the run state, the loan list and single loan, the due-loans lock, the run list, the interest entry insert, the run insert and correction, the debt asset moves, the category and asset checks (still `FOR SHARE`), the loan insert, update and delete, and the correction lookups (latest two months, split check, entry delete and amount update).

The rules stay in `loans.ts` next to their messages: the first-payment-month window, "choose an expense category", "the debt asset must be in won", the latest-month and principal checks, and the schedule built on top of the plan rows. The handlers parse input, call the store inside the same transactions and map the answer.

Responses, status codes, messages and `docs/openapi.json` are unchanged. Not done here: savings.ts and fixed-costs.ts follow in later PRs on #448, so the issue stays open. The loans integration tests need `TEST_DATABASE_URL`, which I do not have locally; CI runs them.
