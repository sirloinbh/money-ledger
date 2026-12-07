# #448 SQL of the savings and fixed-costs routes moved into stores (last step)

`savings.ts` and `fixed-costs.ts` no longer run queries. Every statement moved verbatim into `savings-store.ts` and `fixed-costs-store.ts` as named functions with explicit columns: the list and single-row selects, the due-month queries and their locks, the deposit, entry and run inserts, the cash asset and maturity updates, the category and asset checks (still `FOR SHARE`), the create, update and delete statements, and the confirm-month steps (run lock, split check, amount update, confirm).

The rules and their messages stay next to the handlers: the first-month window, "choose a cash asset", the category kind and hidden checks, the 23503 foreign-key message, and the answer shapes. The transactions and lock order are the same as before, including the deposit count taken after the row lock (#490).

With #448 entries, loans (earlier PRs), savings and fixed-costs all follow the same shape. Responses, status codes, messages and `docs/openapi.json` are unchanged. Not done: the "category is a visible expense category" check is still written once per file (loans, fixed-costs); a shared helper is left for later. The DB integration tests need `TEST_DATABASE_URL`, which I do not have locally; CI runs them.
