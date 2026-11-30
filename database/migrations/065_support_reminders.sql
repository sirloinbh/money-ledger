-- #432 Expected government support payments the owner enters by hand: a name (the program), the month of the year it
-- usually pays, and an optional amount. Whether one was paid comes from the deposits marked as support (#431) with the
-- same program name. Safe to re-run.
CREATE TABLE IF NOT EXISTS ledger_support_reminders (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 100),
  expected_month smallint NOT NULL CHECK (expected_month BETWEEN 1 AND 12),
  expected_amount bigint CHECK (expected_amount IS NULL OR expected_amount >= 0),
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 500),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
