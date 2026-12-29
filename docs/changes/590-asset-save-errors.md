# Show asset save errors next to the asset form (#590)

## Problem

The answer to an asset save was shown only at the top of the portfolio page, above the totals, the allocation and the net worth history. On a phone the button went from "Saving…" back to "Add" and nothing else changed on screen, so a refused save looked like a saved one.

## Change

- The answer to a save, good or bad, shows in the form next to its button.
- When a field is refused, focus moves to it and the reason also shows right below it. On a phone the button is then off screen.
- Loading and deleting keep the message at the top of the page. Only one of the two messages shows at a time.

## Tests

`assets.test.tsx`: a refused field and a refusal from the server show inside the form; the field, or else the button, has focus; the next good save replaces the message.
