-- Stored answers for the Idempotency-Key header on create routes (#446). The table is IDEMPOTENCY_SQL of
-- backend/src/standard/idempotency.ts; backend/test/idempotency.test.ts checks that the two match.
CREATE TABLE IF NOT EXISTS idempotency_keys (
  user_id text NOT NULL,
  scope text NOT NULL,
  key text NOT NULL,
  request_hash text NOT NULL,
  status integer,
  body jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  PRIMARY KEY (user_id, scope, key)
);
CREATE INDEX IF NOT EXISTS idempotency_keys_expires_idx ON idempotency_keys (expires_at);
