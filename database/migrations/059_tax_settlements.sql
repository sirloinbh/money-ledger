-- #392 The year-end tax settlement result, one row per tax year. Safe to re-run.
-- The result (refund or extra tax) is withheld_tax - determined_tax and is posted as one entry in the payment month
-- (entry_id); deleting that entry only clears the link.
CREATE TABLE IF NOT EXISTS ledger_tax_settlements (
  tax_year integer PRIMARY KEY CHECK (tax_year BETWEEN 2000 AND 2100),
  total_salary bigint NOT NULL CHECK (total_salary >= 0),
  determined_tax bigint NOT NULL CHECK (determined_tax >= 0),
  withheld_tax bigint NOT NULL CHECK (withheld_tax >= 0),
  pay_month text NOT NULL CHECK (pay_month ~ '^20[0-9]{2}-(0[1-9]|1[0-2])$'),
  pay_date date NOT NULL,
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 500),
  entry_id bigint REFERENCES ledger_entries (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Default categories for the refund (income) and the extra tax (expense). The names are stored in Korean like the
-- other defaults (the screen shows "Tax refund" and "Tax paid"). A re-run keeps a renamed or hidden one as it is.
INSERT INTO ledger_categories (kind, name)
SELECT kind, name
FROM (
  VALUES
  ('income', U&'\C138\AE08 \D658\AE09'), -- Tax refund
  ('expense', U&'\B0A9\BD80 \C138\AE08') -- Tax paid
) AS added (kind, name)
ON CONFLICT (kind, name) DO NOTHING;
