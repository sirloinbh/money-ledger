import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { IDEMPOTENCY_SQL } from '../src/standard/idempotency.js';

// The Idempotency-Key table (#446): the migration is the shared SQL, unchanged.
test('the migration holds the shared idempotency_keys SQL', () => {
  const migration = readFileSync(
    join(import.meta.dirname, '../../database/migrations/066_idempotency_keys.sql'),
    'utf8',
  ).replace(/\r\n/g, '\n');
  assert.ok(migration.includes(IDEMPOTENCY_SQL));
});
