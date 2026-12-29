# #592 #586 Keep the keyboard focus and the list position

- Issues: <https://github.com/sirloinbh/money-ledger/issues/592>, <https://github.com/sirloinbh/money-ledger/issues/586>
- Branch: `fix/592-form-focus`

## Forms on Goals, Loans and Installment savings (#592)

- Opening a form moves the focus to its first field. Closing it (Cancel or a save) gives the focus back to the button that opened it, or to the section title when that button is gone (`frontend/src/use-form-focus.ts`). The correction form of a loan does the same.
- The opener was chosen over the section title, which fixed costs uses: a loan has a long schedule, and the title would scroll the reader away from the row.
- Deleting a goal now asks in the same dialog as the other lists, instead of swapping the button for "Delete for good" and "Keep". The three lists share `frontend/src/delete-row-button.tsx`: Cancel returns the focus to the button, a delete moves it to the section title.
- While a save runs the buttons are `aria-disabled`, not `disabled`, so the pressed one keeps the focus. Presses are ignored until the answer is there, Cancel included.
- Try again after a failed load moves the focus to the section title, because the button goes away.

## Entry list (#586)

- Deleting an entry still moves the focus to the section title, but the page no longer scrolls to it. In a browser at 390x844, deleting the 31st of 50 rows jumped from 5406 px to the top before; now it stays at 5406 px.

## Verification

- `goals`, `loans`, `savings` and `entries` tests pass (67). New tests cover open, cancel, save, a second press during a save, and delete with cancel, failure and success. Frontend typecheck, ESLint and Prettier on the changed files pass.
- Headless Chrome with the production build and a fake API, 390x844 and 1440x900, with the keyboard: the entry list position, and open, cancel and delete on Goals. No sideways scroll. Loans and savings use the same code and were checked by the tests only.
- Not run on this PC: the full `npm run check` and e2e (memory limit); CI runs them.
