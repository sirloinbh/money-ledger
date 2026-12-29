# Reload the ledger after a payslip or settlement change (#581)

## Problem

A payslip also writes a salary entry, the payslip total of the card deduction and the comparison of the year-end settlement. After a save only the payslip list of the shown year was loaded again. The other sections of the Tax tab stayed as they were for up to 30 seconds, so "Use payslips" could store a total without the new payslip. A payslip saved for another year switched to a list that had not been reloaded.

## Change

- Saving or deleting a payslip or a settlement reloads every ledger read, as loans, savings and support already do.
- Saving the salary in the card deduction section does the same, because the year-end comparison shows that estimate.

## Tests

`payslips.test.tsx`: the card deduction section shows the new total, the entry list is marked stale, and a payslip for another year shows that year's fresh list. `year-end.test.tsx`: a saved settlement marks the entry list stale.
