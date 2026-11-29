-- #389 Loans that add their monthly interest as an expense entry and lower a debt asset by the principal part.
-- Safe to re-run. Amounts are whole won (bigint); the rate is a percent per year, numeric(7,4).
-- A loan is registered with its balance at the first payment month (a loan that already runs is registered with
-- what is still owed and the months that are left). Opening the app and the daily job add every due month.

CREATE TABLE IF NOT EXISTS ledger_loans (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name text NOT NULL CHECK (name = btrim(name) AND char_length(name) BETWEEN 1 AND 30),
  principal bigint NOT NULL CHECK (principal BETWEEN 1 AND 1000000000000000),
  -- Percent per year. A rate change applies to the months added after it.
  annual_rate numeric(7, 4) NOT NULL CHECK (annual_rate >= 0 AND annual_rate <= 100),
  repayment text NOT NULL CHECK (repayment IN ('equal_payment', 'equal_principal', 'interest_only')),
  term_months smallint NOT NULL CHECK (term_months BETWEEN 1 AND 600),
  -- A day past the month's end (29-31) means that month's last day.
  payment_day smallint NOT NULL CHECK (payment_day BETWEEN 1 AND 31),
  -- The month of the first payment: always the 1st of a month.
  start_month date NOT NULL CHECK (start_month = date_trunc('month', start_month)::date),
  -- The debt asset whose balance falls by each principal part; NULL once that asset is deleted (no more months).
  debt_asset_id bigint REFERENCES portfolio_assets (id) ON DELETE SET NULL,
  kind text NOT NULL DEFAULT 'expense' CHECK (kind = 'expense'),
  category_id bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ledger_loans_category_fkey FOREIGN KEY (category_id, kind)
    REFERENCES ledger_categories (id, kind) ON DELETE CASCADE
);

-- One row per loan and month that was handled, so a month is added once even when its entry is deleted later.
-- Months are consecutive from start_month. balance_after is what is owed after that month.
CREATE TABLE IF NOT EXISTS ledger_loan_runs (
  loan_id bigint NOT NULL REFERENCES ledger_loans (id) ON DELETE CASCADE,
  month date NOT NULL CHECK (month = date_trunc('month', month)::date),
  interest bigint NOT NULL CHECK (interest >= 0),
  principal_paid bigint NOT NULL CHECK (principal_paid >= 0),
  balance_after bigint NOT NULL CHECK (balance_after >= 0),
  entry_id bigint UNIQUE REFERENCES ledger_entries (id) ON DELETE SET NULL,
  -- true once the user typed the amounts the bank really charged.
  adjusted boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (loan_id, month)
);

-- The interest and the principal part of the next payment, from what is owed, the yearly percent, the type and the
-- months left (this one included). All numeric, so round() rounds half away from zero. The last month repays the rest.
CREATE OR REPLACE FUNCTION loan_installment(balance numeric, annual_rate numeric, repayment text, remaining integer)
RETURNS TABLE (interest bigint, principal bigint)
LANGUAGE sql IMMUTABLE AS $$
  WITH r AS (SELECT annual_rate / 1200 AS monthly)
  SELECT
    round(balance * r.monthly)::bigint,
    CASE
      WHEN remaining <= 1 THEN balance::bigint
      WHEN repayment = 'interest_only' THEN 0::bigint
      WHEN repayment = 'equal_principal' OR r.monthly = 0 THEN least(balance, round(balance / remaining))::bigint
      ELSE least(
        balance,
        greatest(
          0,
          round(balance * r.monthly / (1 - power(1 + r.monthly, -remaining))) - round(balance * r.monthly)
        )
      )::bigint
    END
  FROM r
$$;

-- Default category for the interest entries (a re-run keeps it; a renamed or hidden one stays as the user left it).
INSERT INTO ledger_categories (kind, name)
VALUES ('expense', U&'\B300\CD9C\C774\C790') -- Loan interest
ON CONFLICT (kind, name) DO NOTHING;
