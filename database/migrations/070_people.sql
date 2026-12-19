-- #539 The people the app has seen: one row per signed-in person, filled on the person's first request. A background
-- job reads it to know whom to run for. It holds only the shared-auth user id, so it is shared on purpose (no
-- user_id, no row-level security). Adds a table only; no row is read, changed or deleted. Safe to re-run.
CREATE TABLE IF NOT EXISTS app_people (
  user_id text PRIMARY KEY CHECK (user_id <> ''),
  first_seen_at timestamptz NOT NULL DEFAULT now()
);
