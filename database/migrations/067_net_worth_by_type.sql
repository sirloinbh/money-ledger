-- #458 The asset total of each type on the day a net worth snapshot was saved, for the sparkline on each type's total.
-- Safe to re-run. A JSON object like {"cash": 3000000, "stock": 1200000}: assets only (debts are not a type here), in
-- whole won, a type without a won value that day left out. Days saved before this column was added have {}.

ALTER TABLE net_worth_snapshots ADD COLUMN IF NOT EXISTS by_type jsonb NOT NULL DEFAULT '{}'::jsonb;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'net_worth_snapshots_by_type_check') THEN
    ALTER TABLE net_worth_snapshots ADD CONSTRAINT net_worth_snapshots_by_type_check
      CHECK (jsonb_typeof(by_type) = 'object');
  END IF;
END $$;
