-- #390 Installment savings (jeokgeum): a monthly deposit that is a transfer entry, not spending, and raises a cash
-- asset. Safe to re-run. Amounts are whole won (bigint); the rate is a percent per year, numeric(7,4).
-- User decision (2026-11-29, #390): each deposit is a ledger entry of the new kind `transfer`, which the summaries,
-- reports, budgets and trends skip (they only add up income and expense).

ALTER TABLE ledger_entries DROP CONSTRAINT IF EXISTS ledger_entries_kind_check;
ALTER TABLE ledger_entries
  ADD CONSTRAINT ledger_entries_kind_check CHECK (kind IN ('income', 'expense', 'transfer'));
-- A transfer has no category (the category key is (id, kind) and categories are income or expense only).
ALTER TABLE ledger_entries DROP CONSTRAINT IF EXISTS ledger_entries_transfer_category_check;
ALTER TABLE ledger_entries
  ADD CONSTRAINT ledger_entries_transfer_category_check CHECK (kind <> 'transfer' OR category_id IS NULL);

CREATE TABLE IF NOT EXISTS ledger_savings (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name text NOT NULL CHECK (name = btrim(name) AND char_length(name) BETWEEN 1 AND 30),
  monthly_amount bigint NOT NULL CHECK (monthly_amount BETWEEN 1 AND 1000000000000000),
  -- A day past the month's end (29-31) means that month's last day.
  deposit_day smallint NOT NULL CHECK (deposit_day BETWEEN 1 AND 31),
  -- The month of the first deposit: always the 1st of a month.
  start_month date NOT NULL CHECK (start_month = date_trunc('month', start_month)::date),
  term_months smallint NOT NULL CHECK (term_months BETWEEN 1 AND 120),
  annual_rate numeric(7, 4) NOT NULL CHECK (annual_rate >= 0 AND annual_rate <= 100),
  interest_type text NOT NULL CHECK (interest_type IN ('simple', 'compound')),
  -- The cash asset each deposit raises; NULL once that asset is deleted (no more deposits).
  asset_id bigint REFERENCES portfolio_assets (id) ON DELETE SET NULL,
  -- Set once, when the interest was paid at maturity.
  matured_on date,
  interest_paid bigint CHECK (interest_paid >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ledger_savings_matured_check CHECK ((matured_on IS NULL) = (interest_paid IS NULL))
);

-- One row per account and month that was deposited, so a month is added once even when its entry is deleted later.
-- Months are consecutive from start_month.
CREATE TABLE IF NOT EXISTS ledger_savings_runs (
  savings_id bigint NOT NULL REFERENCES ledger_savings (id) ON DELETE CASCADE,
  month date NOT NULL CHECK (month = date_trunc('month', month)::date),
  amount bigint NOT NULL CHECK (amount > 0),
  entry_id bigint UNIQUE REFERENCES ledger_entries (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (savings_id, month)
);

-- The interest at maturity of `n` monthly deposits made at the start of each month (the 1st deposit earns n months):
-- simple = monthly x rate x n(n+1)/2 / 12; compound (monthly) = the future value of the deposits minus what was
-- paid in. All numeric, so round() rounds half away from zero.
CREATE OR REPLACE FUNCTION savings_interest(monthly numeric, annual_rate numeric, n integer, interest_type text)
RETURNS bigint
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN annual_rate = 0 THEN 0::bigint
    WHEN interest_type = 'simple' THEN round(monthly * annual_rate * n * (n + 1) / 2400)::bigint
    ELSE round(
      monthly * (1 + annual_rate / 1200) * (power(1 + annual_rate / 1200, n) - 1) / (annual_rate / 1200)
        - monthly * n
    )::bigint
  END
$$;
