-- #574 Finished reports follow a change of a payment's split. Safe to re-run.
-- Reports count the parts of a split payment (view ledger_entry_parts), but 026 logs changes of ledger_entries only. A
-- split, an undone split or money moved between parts can leave the entry's own row as it was, so nothing was logged and
-- the saved report kept the old categories. This logs the entry's date for those changes, with the same shared lock and
-- the same saved-report filter as spending_reports_log_change (026).
CREATE OR REPLACE FUNCTION spending_reports_log_split_change() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND (OLD.entry_id, OLD.category_id, OLD.amount)
      IS NOT DISTINCT FROM (NEW.entry_id, NEW.category_id, NEW.amount) THEN
    RETURN NULL; -- only the order of the parts changed
  END IF;
  PERFORM pg_advisory_xact_lock_shared(hashtext('spending_reports'));
  -- When the entry itself is deleted its row is already gone here, and 026 has logged its date.
  INSERT INTO spending_report_changes (entry_date)
  SELECT e.entry_date FROM ledger_entries e
  WHERE e.id IN (OLD.entry_id, NEW.entry_id) AND e.kind = 'expense' AND EXISTS (
    SELECT 1 FROM spending_reports r
    WHERE e.entry_date BETWEEN (r.start_date - CASE r.period WHEN 'week' THEN interval '7 days'
                                                             ELSE interval '1 month' END)::date
                           AND r.end_date
  );
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS ledger_entry_splits_log_report_change ON ledger_entry_splits;
CREATE TRIGGER ledger_entry_splits_log_report_change
  AFTER INSERT OR UPDATE OR DELETE ON ledger_entry_splits
  FOR EACH ROW EXECUTE FUNCTION spending_reports_log_split_change();
