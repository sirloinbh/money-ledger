-- #431 An income deposit marked as government support: which program paid it, and the category it had before, so
-- undoing the mark restores it. One row per entry; deleting the entry deletes the mark. Safe to re-run.
CREATE TABLE IF NOT EXISTS ledger_support_marks (
  entry_id bigint PRIMARY KEY REFERENCES ledger_entries (id) ON DELETE CASCADE,
  program text NOT NULL CHECK (char_length(program) BETWEEN 1 AND 100),
  previous_category_id bigint,
  created_at timestamptz NOT NULL DEFAULT now()
);
