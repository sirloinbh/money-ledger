# #448 SQL of the entries routes moved to entries-store.ts (first step)

`backend/src/ledger/entries.ts` (545 lines) no longer runs queries except the list filter conditions in `listFilter` (kept there, shared with the CSV export as the issue asks). Every statement moved verbatim into `entries-store.ts` as a named function with explicit columns: list page and count, uncategorized list, single entry, kind and category lookups, the four insert/update statements, deposit-account lookup, delete, and the three transactions (classify, apply-suggestions) and apply-rules. The handlers parse input, call the store and map the answer.

Responses, status codes, messages and `docs/openapi.json` are unchanged. No service layer was added: the rules the handlers re-check (category kind and hidden) stay in `entries.ts` next to the messages. Loans, savings and fixed-costs follow in later PRs on #448.
