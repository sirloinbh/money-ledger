-- #391 Monthly payslips. Safe to re-run.
-- A payslip keeps the gross pay, each deduction and bonus line, and the net pay. The net pay is posted as one salary
-- income entry per pay month (entry_id); deleting that entry only clears the link, the payslip stays.
CREATE TABLE IF NOT EXISTS ledger_payslips (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  pay_month text NOT NULL UNIQUE CHECK (pay_month ~ '^20[0-9]{2}-(0[1-9]|1[0-2])$'),
  pay_date date NOT NULL,
  gross_pay bigint NOT NULL CHECK (gross_pay >= 0),
  net_pay bigint NOT NULL CHECK (net_pay >= 0),
  entry_id bigint REFERENCES ledger_entries (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ledger_payslip_lines (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  payslip_id bigint NOT NULL REFERENCES ledger_payslips (id) ON DELETE CASCADE,
  position integer NOT NULL CHECK (position >= 0),
  kind text NOT NULL CHECK (kind IN ('deduction', 'bonus')),
  code text NOT NULL CHECK (code IN (
    'income_tax', 'local_income_tax', 'national_pension', 'health_insurance', 'long_term_care',
    'employment_insurance', 'other'
  )),
  name text CHECK (name = btrim(name) AND char_length(name) BETWEEN 1 AND 30),
  amount bigint NOT NULL CHECK (amount > 0),
  CONSTRAINT ledger_payslip_lines_other_has_name CHECK (code <> 'other' OR name IS NOT NULL),
  CONSTRAINT ledger_payslip_lines_bonus_is_other CHECK (kind <> 'bonus' OR code = 'other')
);

CREATE INDEX IF NOT EXISTS ledger_payslip_lines_payslip_idx ON ledger_payslip_lines (payslip_id, position);
