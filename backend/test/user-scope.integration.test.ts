import assert from 'node:assert/strict';
import { test } from 'node:test';

import type express from 'express';
import { Client, Pool } from 'pg';

import { defaultCategories } from '../src/ledger/default-categories.js';
import { listPeople } from '../src/people.js';
import { forEachPerson } from '../src/per-person.js';
import { dbIsolated, runAsUser, scopedPool } from '../src/user-scope.js';
import { resetDatabase, runMigration, withApi } from './helpers.js';
import { testDatabase } from './test-database.js';

// #444, project-standards#1321: with the database role that row-level security applies to, one user cannot read or
// change another user's rows, the backup download holds only the caller's rows, and the KakaoTalk, Level and restore
// routes are the owner's alone (#570). Restore itself is not exercised here (backup.integration.test.ts).
// Needs a test DB where this role may create roles.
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
  // Owner-only: the KakaoTalk skill stays the owner's (#539, user choice C; #384 removes it).
  'kakao_connection',
  'kakao_login_states',
  'kakao_commands',
  // #539 The people the jobs run for: only shared-auth user ids.
  'app_people',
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
          // B starts with the default list (#444) and sees none of A's own categories.
          const namesOfB = (categoriesOfB.data['categories'] as { id: number; name: string }[]).map(
            (row) => row.name,
          );
          assert.equal(namesOfB.length, defaultCategories.length, 'user B has only the defaults');
          assert.equal(namesOfB.includes('Pets'), false, 'user B sees no category of user A');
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

          const ownCategory = await call('/api/ledger/categories', {
            method: 'POST',
            body: { kind: 'expense', name: 'Hobby' },
            headers: as('user-b'),
          });
          assert.equal(ownCategory.status, 201, 'user B can add its own category');

          const entriesOfA = await call('/api/ledger/entries', { headers: as('user-a') });
          assert.equal((entriesOfA.data['entries'] as { id: number }[]).length, 1);
          assert.equal((entriesOfA.data['entries'] as { amount: number }[])[0]?.amount, 12_500);

          const exportB = await call('/api/backup', { headers: as('user-b') });
          const tables = (exportB.data['tables'] ?? {}) as Record<string, unknown[]>;
          assert.equal(tables['ledger_entries']?.length, 0, 'user B’s file holds no entry of A');
          assert.equal(
            tables['ledger_categories']?.length,
            defaultCategories.length + 1,
            'user B’s file holds B’s defaults and B’s own category, none of A’s',
          );
        },
        { auth: asHeader },
      );
    });

    // #570 The single-owner routes, and the Level tables in the backup file.
    await t.test('only the owner reaches KakaoTalk, Level and restore', async () => {
      await withApi(
        rolePool,
        async (call) => {
          const as = (user: string) => ({ 'x-test-user': user });
          for (const [path, method] of [
            ['/api/Kakao/connection', 'GET'],
            ['/api/level', 'GET'],
            ['/api/backup/restore', 'POST'],
          ] as const) {
            const other = await call(path, { method, headers: as('user-b') });
            assert.equal(other.status, 403, `${method} ${path}`);
          }
          assert.equal((await call('/api/level', { headers: as('user-a') })).status, 200);
          const owner = await call('/api/backup/restore', {
            method: 'POST',
            body: {},
            headers: as('user-a'),
          });
          assert.notEqual(owner.status, 403);
          const tablesOf = async (user: string) =>
            Object.keys(
              (await call('/api/backup', { headers: as(user) })).data['tables'] as object,
            );
          assert.ok((await tablesOf('user-a')).includes('goal_settings'));
          assert.equal((await tablesOf('user-b')).includes('goal_settings'), false);
          assert.equal((await tablesOf('user-b')).includes('level_plans'), false);
        },
        { auth: asHeader, access: { ownerUserId: 'user-a', isolated: true } },
      );
    });

    // #444 Category names are unique per person, and a new person starts with the default list.
    await t.test('category names are per person and a new person gets the defaults', async () => {
      await withApi(
        rolePool,
        async (call) => {
          const as = (user: string) => ({ 'x-test-user': user });
          const list = async (user: string) =>
            (
              (await call('/api/ledger/categories', { headers: as(user) })).data['categories'] as {
                name: string;
                kind: string;
              }[]
            ).map((row) => `${row.kind}/${row.name}`);

          const first = await list('name-user-c');
          assert.equal(
            first.length,
            defaultCategories.length,
            'a new person gets the default list',
          );
          assert.deepEqual(
            [...first].sort(),
            defaultCategories.map(([kind, name]) => `${kind}/${name}`).sort(),
          );

          const food = defaultCategories[0]![1];
          const again = await call('/api/ledger/categories', {
            method: 'POST',
            body: { kind: 'expense', name: food },
            headers: as('name-user-c'),
          });
          assert.equal(again.status, 409, 'the same person cannot repeat a name');

          // Another person has their own "Food" and their own "Pets", even though C already has the same names.
          const other = await call('/api/ledger/categories', {
            method: 'POST',
            body: { kind: 'expense', name: 'Pets' },
            headers: as('name-user-d'),
          });
          assert.equal(other.status, 201);
          const same = await call('/api/ledger/categories', {
            method: 'POST',
            body: { kind: 'expense', name: 'Pets' },
            headers: as('name-user-c'),
          });
          assert.equal(same.status, 201, 'C may use a name D already uses');
          assert.equal(
            (await list('name-user-d')).filter((name) => name === `expense/${food}`).length,
            1,
            'D has one Food of their own',
          );

          // A renamed default does not come back on the next request.
          const renamed = (await call('/api/ledger/categories', { headers: as('name-user-c') }))
            .data['categories'] as { id: number; name: string }[];
          const id = renamed.find((row) => row.name === food)!.id;
          assert.equal(
            (
              await call(`/api/ledger/categories/${String(id)}`, {
                method: 'PATCH',
                body: { name: 'Meals' },
                headers: as('name-user-c'),
              })
            ).status,
            200,
          );
          assert.equal((await list('name-user-c')).includes(`expense/${food}`), false);
          // The migration is safe to run again.
          await runMigration(owner, '069_category_names_per_user.sql');
        },
        { auth: asHeader },
      );
    });

    await t.test(
      'a job runs once per person, and each person has their own pick (#539)',
      async () => {
        const jobPool = scopedPool(rolePool);
        const {
          rows: [security],
        } = await owner.query<{ id: string }>(
          "INSERT INTO securities (market, symbol, name, kind, currency) VALUES ('KOSPI', '005930', 'Samsung', 'stock', 'KRW') RETURNING id",
        );
        const insertPick = (day: string) =>
          jobPool.query(
            `INSERT INTO daily_picks (pick_date, news_item_ids, story_title, story_summary, economic_effect, reasoning,
                                    security_id, model, raw_response)
           VALUES ($1, ARRAY[1], 't', 's', 'e', 'r', ${security?.id ?? 0}, 'm', '{}') ON CONFLICT (user_id, pick_date) DO NOTHING`,
            [day],
          );
        const logged: unknown[] = [];
        const queue = forEachPerson(
          {
            name: 'test-queue',
            handler: async () => {
              await insertPick('2026-12-01');
            },
          },
          () => Promise.resolve(['job-a', 'job-b']),
          (line) => logged.push(line),
        );
        const info = { id: 'j', queue: 'test-queue', attempt: 1, requestId: null };
        await queue.handler({}, info).catch((error: unknown) => {
          throw new Error(`${String(error)} ${JSON.stringify(logged)}`);
        });
        // The same job again: one pick per person per day.
        await insertPick('2026-12-01').catch(() => undefined);
        const seen = async (userId: string, table: string) =>
          (await runAsUser(userId, () => jobPool.query(`SELECT count(*)::int AS n FROM ${table}`)))
            .rows[0].n as number;
        for (const person of ['job-a', 'job-b']) {
          assert.equal(await seen(person, 'daily_picks'), 1, `${person} has one pick`);
        }
        assert.equal(await seen('job-c', 'daily_picks'), 0, 'another person sees none');
        const all = await owner.query(
          "SELECT user_id FROM daily_picks WHERE pick_date = '2026-12-01' ORDER BY 1",
        );
        assert.deepEqual(
          all.rows.map((row: { user_id: string }) => row.user_id),
          ['job-a', 'job-b'],
        );
        // The people list: the owner first, then everyone seen, once.
        // The earlier requests in this file recorded their users; start from an empty list.
        await owner.query('DELETE FROM app_people');
        await owner.query(
          "INSERT INTO app_people (user_id) VALUES ('job-a'), ('job-b'), ('owner-x')",
        );
        assert.deepEqual(await listPeople(owner, { ownerUserId: 'owner-x', isolated: true }), [
          'owner-x',
          'job-a',
          'job-b',
        ]);
        assert.deepEqual(await listPeople(owner, { ownerUserId: 'owner-x', isolated: false }), [
          'owner-x',
        ]);
        await runMigration(owner, '070_people.sql');
        await runMigration(owner, '071_daily_picks_per_person.sql');
      },
    );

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
