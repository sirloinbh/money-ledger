import assert from 'node:assert/strict';
import { test } from 'node:test';

import type express from 'express';
import { Client, Pool } from 'pg';

import { dbIsolated } from '../src/user-scope.js';
import { resetDatabase, withApi } from './helpers.js';
import { testDatabase } from './test-database.js';

// #444, project-standards#1321: with the database role that row-level security applies to, one user cannot read,
// change or restore into another user's rows. Needs a test DB where this role may create roles.
const url = await testDatabase();

// The sign-in stand-in: the test names the user in a header.
const asHeader: express.RequestHandler = (req, _res, next) => {
  const id = req.headers['x-test-user'];
  (req as { user?: unknown }).user = { id: typeof id === 'string' ? id : 'nobody' };
  next();
};

// A table must either hold a person's data (user_id and a forced policy) or be listed here as shared on purpose.
const sharedTables = new Set([
  'schema_migrations',
  'app_settings',
  'idempotency_keys',
  'securities',
  'security_prices',
  'fx_rates',
  'price_fetch_state',
  'price_api_calls',
  'krx_market_days',
  'krx_holidays',
  'krx_holiday_sync',
  'base_rates',
  'news_items',
  // The Level module (central module).
  'goal_settings',
  'goal_metrics',
  'level_plans',
  'level_results',
  'plan_revisions',
  'sub_goals',
  'goal_links',
  // Single-owner until stage 3.
  'kakao_connection',
  'kakao_login_states',
  'kakao_commands',
]);

test(
  'one user cannot reach another user’s rows, and every table is shared on purpose or scoped',
  { skip: !url },
  async (t) => {
    const owner = new Pool({ connectionString: url });
    const role = `ul_${process.pid}`;
    const admin = new Client({ connectionString: url });
    await admin.connect();
    t.after(async () => {
      await owner.end();
      await admin.query(`DROP OWNED BY ${role}`).catch(() => undefined);
      await admin.query(`DROP ROLE IF EXISTS ${role}`);
      await admin.end();
    });
    await resetDatabase(owner);
    // The backup export reads the runner's history table, which resetDatabase does not make.
    await owner.query(
      'CREATE TABLE schema_migrations (name text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())',
    );
    await owner.query(
      "INSERT INTO schema_migrations (name, checksum) VALUES ('068_user_scope.sql', 'test')",
    );
    await admin.query(`DROP OWNED BY ${role}`).catch(() => undefined);
    await admin.query(`DROP ROLE IF EXISTS ${role}`);
    await admin.query(`CREATE ROLE ${role} LOGIN PASSWORD 'pw' NOSUPERUSER NOBYPASSRLS`);
    await admin.query(`GRANT USAGE ON SCHEMA public TO ${role}`);
    await admin.query(`GRANT ALL ON ALL TABLES IN SCHEMA public TO ${role}`);
    await admin.query(`GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO ${role}`);
    const roleUrl = new URL(url as string);
    roleUrl.username = role;
    roleUrl.password = 'pw';
    const rolePool = new Pool({ connectionString: roleUrl.toString() });
    t.after(() => rolePool.end());
    assert.equal(
      await dbIsolated(rolePool),
      true,
      'the test role is subject to row-level security',
    );
    assert.equal(await dbIsolated(owner), false, 'the owner role skips it');

    await t.test('user B sees and changes nothing of user A', async () => {
      await withApi(
        rolePool,
        async (call) => {
          const as = (user: string) => ({ 'x-test-user': user });
          const createdCategory = await call('/api/ledger/categories', {
            method: 'POST',
            body: { kind: 'expense', name: 'Pets' },
            headers: as('user-a'),
          });
          assert.equal(createdCategory.status, 201);
          const categoryId = (createdCategory.data['category'] as { id: number }).id;
          const created = await call('/api/ledger/entries', {
            method: 'POST',
            body: { date: '2026-11-03', kind: 'expense', amount: 12_500, categoryId },
            headers: as('user-a'),
          });
          assert.equal(created.status, 201);
          const entryId = (created.data['entry'] as { id: number }).id;

          const categoriesOfB = await call('/api/ledger/categories', { headers: as('user-b') });
          assert.deepEqual(categoriesOfB.data['categories'], [], 'user B sees no category');
          const entriesOfB = await call('/api/ledger/entries', { headers: as('user-b') });
          assert.deepEqual(entriesOfB.data['entries'], [], 'user B sees no entry');

          const changed = await call(`/api/ledger/entries/${entryId}`, {
            method: 'PUT',
            body: { date: '2026-11-03', kind: 'expense', amount: 1, categoryId },
            headers: as('user-b'),
          });
          assert.equal(changed.status, 404, 'user B cannot change the entry of user A');
          const removed = await call(`/api/ledger/entries/${entryId}`, {
            method: 'DELETE',
            headers: as('user-b'),
          });
          assert.equal(removed.status, 404, 'user B cannot delete the entry of user A');
          const renamed = await call(`/api/ledger/categories/${categoryId}`, {
            method: 'PATCH',
            body: { name: 'Taken' },
            headers: as('user-b'),
          });
          assert.equal(renamed.status, 404, 'user B cannot rename the category of user A');

          const sameName = await call('/api/ledger/categories', {
            method: 'POST',
            body: { kind: 'expense', name: 'Pets' },
            headers: as('user-b'),
          });
          assert.equal(
            sameName.status,
            201,
            'a category name is unique per user, so B may reuse it',
          );

          const entriesOfA = await call('/api/ledger/entries', { headers: as('user-a') });
          assert.equal((entriesOfA.data['entries'] as { id: number }[]).length, 1);
          assert.equal((entriesOfA.data['entries'] as { amount: number }[])[0]?.amount, 12_500);

          const exportB = await call('/api/backup', { headers: as('user-b') });
          const tables = (exportB.data['tables'] ?? {}) as Record<string, unknown[]>;
          assert.equal(tables['ledger_entries']?.length, 0, 'user B’s file holds no entry of A');
          assert.equal(
            tables['ledger_categories']?.length,
            1,
            'user B’s file holds only B’s category',
          );
        },
        { auth: asHeader },
      );
    });

    await t.test(
      'every table is shared on purpose or has user_id, a forced policy and a policy',
      async () => {
        const { rows } = await owner.query<{
          table: string;
          scoped: boolean;
          forced: boolean;
          policy: boolean;
        }>(
          `SELECT c.relname AS table,
              EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'user_id' AND NOT a.attisdropped) AS scoped,
              c.relforcerowsecurity AS forced,
              EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = c.oid) AS policy
         FROM pg_class c WHERE c.relkind = 'r' AND c.relnamespace = 'public'::regnamespace`,
        );
        const problems = rows.flatMap((row) =>
          sharedTables.has(row.table) || (row.scoped && row.forced && row.policy)
            ? []
            : [
                `${row.table}: no user_id, forced row-level security and policy (add it to 068 or to sharedTables)`,
              ],
        );
        assert.deepEqual(problems, []);
      },
    );
  },
);
