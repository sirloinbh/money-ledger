# Create the interest entry when a loan month is corrected from none (#418)

`PUT /api/ledger/loans/:id/months/:month` only updated or deleted the month's interest entry. When the month had none (the scheduled interest was 0) and the user typed a real interest, the run was saved with that interest and no expense entry, so month and year totals missed it. If the entry had been turned into another kind, the code silently unlinked it.

| File                                     | Change                                                                                                                                                                                                         |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `backend/src/ledger/loans.ts`            | A month whose scheduled interest was 0 and has no entry gets an expense entry (loan category, loan name, payment day) when corrected to a positive interest; an entry that is no longer an expense returns 409 |
| `backend/test/loans.integration.test.ts` | Both cases; a second correction changes the new entry instead of adding another                                                                                                                                |

An entry the user deleted on purpose is not recreated by a correction that keeps the same interest.
