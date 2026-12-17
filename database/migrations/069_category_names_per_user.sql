-- #444 Category names are unique per person: two people may each have a category "Food". Safe to re-run.
-- The old key (kind, name) is found by its columns, not by its name, then replaced by (user_id, kind, name).
-- 059, 060 and 063 name ON CONFLICT (kind, name); they ran before this file and are not run again by the migration
-- runner (a test that runs one of them on a finished schema uses the helper that follows this key).
DO $$
DECLARE
  old_name text;
BEGIN
  SELECT c.conname INTO old_name
  FROM pg_constraint c
  WHERE c.conrelid = 'ledger_categories'::regclass AND c.contype = 'u'
    AND (SELECT string_agg(a.attname::text, ',' ORDER BY array_position(c.conkey, a.attnum))
         FROM pg_attribute a WHERE a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)) = 'kind,name';
  IF old_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE ledger_categories DROP CONSTRAINT %I', old_name);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'ledger_categories'::regclass AND conname = 'ledger_categories_user_kind_name_key'
  ) THEN
    ALTER TABLE ledger_categories
      ADD CONSTRAINT ledger_categories_user_kind_name_key UNIQUE (user_id, kind, name);
  END IF;
END
$$;
