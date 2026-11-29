# Refuse deleting a savings deposit that belongs to an account (#417)

Deleting a savings deposit (a `transfer` entry) from the entry list only removed the entry row. The cash asset stayed raised and the savings account still counted the month as paid, so the balance, the deposits made and the ledger disagreed.

| File                                       | Change                                                                                                                                                            |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `backend/src/ledger/entries.ts`            | `DELETE /api/ledger/entries/:id` returns 409 naming the account when a savings run still points at the entry; the edit message no longer says "Delete it instead" |
| `backend/test/savings.integration.test.ts` | A deposit of an account cannot be deleted (asset and entry unchanged); after the account is removed the deposit is deletable                                      |

A deposit whose account was removed is an ordinary entry again and can be deleted.
