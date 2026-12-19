-- #539 Stage 3 of the per-person data (epic sirloinbh/project-standards#1321). The daily pick is one per person per
-- day: the key pick_date (found by its columns) becomes (user_id, pick_date). daily_picks already has user_id (068).
-- Only a key is widened: no row is read, changed or deleted. The KakaoTalk tables stay owner-only (user choice C).
-- Safe to re-run.
DO $$
DECLARE
  old_name text;
BEGIN
  SELECT c.conname INTO old_name
  FROM pg_constraint c
  WHERE c.conrelid = 'daily_picks'::regclass AND c.contype = 'u'
    AND (SELECT string_agg(a.attname::text, ',' ORDER BY array_position(c.conkey, a.attnum))
         FROM pg_attribute a WHERE a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)) = 'pick_date';
  IF old_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE daily_picks DROP CONSTRAINT %I', old_name);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conrelid = 'daily_picks'::regclass AND conname = 'daily_picks_user_pick_date_key'
  ) THEN
    ALTER TABLE daily_picks ADD CONSTRAINT daily_picks_user_pick_date_key UNIQUE (user_id, pick_date);
  END IF;
END
$$;
