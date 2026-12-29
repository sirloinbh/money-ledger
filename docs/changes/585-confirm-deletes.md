# Ask before four one-tap deletes (#585)

## Problem

Deleting a payslip, a year-end settlement, a dividend or interest record, or an expected payment ran on one tap, next to Edit. A mis-tap on a phone removed a whole payslip that had to be typed again from paper. The rest of the app asks first or offers Undo.

## Change

- The four Delete buttons open the existing `ConfirmDialog`. No request is sent before "Delete" is pressed there.
- The payslip and settlement questions say that the linked ledger entry is deleted too. A settlement with a result of ₩0 has no entry, so its question does not say it.
- When the question closes, focus goes to the section heading, because the row that held the button may be gone.
- If the delete fails, the question closes and the section's notice shows the reason.

## Tests

`payslips`, `year-end`, `investment-income` and `support` component tests: no DELETE before the confirmation, the text of the question, and focus on the section heading.
