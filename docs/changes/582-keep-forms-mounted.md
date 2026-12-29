# Keep the goal and income forms during reloads (#582)

## Problem

When a background refresh failed, the Goals and investment income sections replaced everything with "Could not load", so an open form lost what was typed. Coming back from another app on a weak connection was enough. Changing the income year replaced the whole block with "Loading income": the year select lost focus and an open form was discarded, and after a failed load no other year could be chosen.

## Change

- Both sections show the full error only when there is nothing to show. With data, the content stays and the error with "Try again" goes above it.
- Investment income: the year select and the form are outside the part that loads. While another year loads, the figures of the year before stay, dimmed and labelled with their own year. If that year fails, no figures are shown and the other years stay on offer.
- The "Add dividend or interest" button and form moved from inside the last card to just below it, so they do not depend on the figures.

## Tests

`goals.test.tsx` and `investment-income.test.tsx`: a failed refresh keeps the typed text; a year change keeps the select, its focus and the form while loading and after a failure.
