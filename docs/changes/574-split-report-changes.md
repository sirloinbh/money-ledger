# Rebuild finished reports when a payment's split changes (#574)

## Problem

Reports count the parts of a split payment, but the change log that triggers a rebuild watched only `ledger_entries`. Splitting a payment, moving money between its smaller parts or undoing the split can leave the entry's own row unchanged, so a saved report kept the old categories. This broke the #205 decision that finished reports follow later changes.

## Change

- Migration `073_split_report_changes.sql`: a trigger on `ledger_entry_splits` logs the entry's date, with the same shared lock and saved-report filter as migration 026. It adds a function and a trigger only; no existing row is read or changed.
- `backend/src/ledger/reports.ts`: a rebuilt report is written only when its numbers changed. Every save of a split payment writes its parts again, so without this a new note would show the report as updated.
- A restore still switches the trigger off: it uses `DISABLE TRIGGER USER` on every restored table.

## Limits

A split changed before this migration is not logged afterwards. Such a report is corrected by the next change of any expense in its period.

## Rollback

`DROP TRIGGER ledger_entry_splits_log_report_change ON ledger_entry_splits; DROP FUNCTION spending_reports_log_split_change();` No data is lost.

## Tests

`backend/test/reports.integration.test.ts`: a split, a change of only the smaller parts, a note alone, and an undone split, all through the API.
