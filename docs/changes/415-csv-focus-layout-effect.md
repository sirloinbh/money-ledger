# Move CSV preview focus into the commit (#415)

`EntryCsv` moved focus to the preview heading in a passive `useEffect`. The preview is set after an awaited fetch, outside `act`, so React could run that effect after the heading was already in the DOM. `findByRole` resolves on the DOM change, so `expect(heading).toHaveFocus()` in `frontend/src/entry-csv.test.tsx` failed once in CI (PR #412) and passed on rerun.

| File                              | Change                                                                                         |
| --------------------------------- | ---------------------------------------------------------------------------------------------- |
| `frontend/src/entry-csv.tsx`      | The preview-heading focus runs in `useLayoutEffect`, in the same commit that shows the heading |
| `frontend/src/entry-csv.test.tsx` | Unchanged: the assertions stay strict, with no retry or longer timeout                         |

Verification: the file passed 20 runs in a row (see the PR).
