import assert from 'node:assert/strict';
import { test } from 'node:test';

import { Pool } from 'pg';

import { purgeExpiredKeys } from '../src/standard/idempotency.js';
import { runMigration, withApi } from './helpers.js';
import { must } from './must.js';
import { testDatabase } from './test-database.js';

// #446 One Idempotency-Key, one record: a create sent twice after a lost answer adds one row.
const url = await testDatabase();

test(
  'an entry sent twice with one key is added once, and a new key adds a second',
  { skip: !url },
  async (t) => {
    const pool = new Pool({ connectionString: url });
    t.after(() => pool.end());
    await pool.query('TRUNCATE ledger_categories RESTART IDENTITY CASCADE');
    await runMigration(pool, '002_ledger_categories.sql');
    await runMigration(pool, '003_ledger_entries.sql');
    await runMigration(pool, '066_idempotency_keys.sql');
    await pool.query('TRUNCATE idempotency_keys');

    const entry = { date: '2026-11-03', kind: 'expense', amount: 4500, memo: 'idempotency test' };
    const count = async () =>
      Number(
        must((await pool.query<{ n: string }>('SELECT count(*) AS n FROM ledger_entries')).rows[0])
          .n,
      );

    await withApi(pool, async (call) => {
      const key = crypto.randomUUID();
      const first = await call('/api/ledger/entries', {
        method: 'POST',
        body: entry,
        headers: { 'Idempotency-Key': key },
      });
      assert.equal(first.status, 201);
      const again = await call('/api/ledger/entries', {
        method: 'POST',
        body: entry,
        headers: { 'Idempotency-Key': key },
      });
      assert.equal(again.status, 201);
      assert.deepEqual(again.data, first.data);
      assert.equal(again.headers.get('Idempotent-Replay'), 'true');
      assert.equal(await count(), 1);

      // The same key with another amount is refused and adds nothing.
      const other = await call('/api/ledger/entries', {
        method: 'POST',
        body: { ...entry, amount: 9000 },
        headers: { 'Idempotency-Key': key },
      });
      assert.equal(other.status, 422);
      assert.equal(await count(), 1);

      // A new key is a new entry; a request without a key still works as before.
      const second = await call('/api/ledger/entries', {
        method: 'POST',
        body: entry,
        headers: { 'Idempotency-Key': crypto.randomUUID() },
      });
      assert.equal(second.status, 201);
      assert.notEqual(
        (second.data as { entry?: { id: number } }).entry?.id,
        (first.data as { entry?: { id: number } }).entry?.id,
      );
      const plain = await call('/api/ledger/entries', { method: 'POST', body: entry });
      assert.equal(plain.status, 201);
      assert.equal(await count(), 3);
    });
  },
);

// #1471 The purge deletes expired answers and keeps the live ones.
test(
  'purgeExpiredKeys deletes the expired answers and keeps the others',
  { skip: !url },
  async (t) => {
    const pool = new Pool({ connectionString: url });
    t.after(() => pool.end());
    await runMigration(pool, '066_idempotency_keys.sql');
    await pool.query('TRUNCATE idempotency_keys');
    await pool.query(
      `INSERT INTO idempotency_keys (user_id, scope, key, request_hash, status, body, expires_at)
     VALUES ('u', 'POST /x', 'old', 'h', 201, '{}', now() - interval '1 hour'),
            ('u', 'POST /x', 'new', 'h', 201, '{}', now() + interval '1 hour')`,
    );
    await purgeExpiredKeys(pool);
    const { rows } = await pool.query<{ key: string }>('SELECT key FROM idempotency_keys');
    assert.deepEqual(
      rows.map((row) => row.key),
      ['new'],
    );
    await pool.query('TRUNCATE idempotency_keys');
  },
);
