import assert from 'node:assert/strict';
import { test } from 'node:test';

import type express from 'express';
import type { Pool } from 'pg';

import {
  accessFromEnv,
  currentIsOwner,
  currentUserId,
  LOCAL_USER_ID,
  scopedPool,
  toolsAsCaller,
  userScope,
} from '../src/user-scope.js';
import { withApi } from './helpers.js';

type Call = { text: string; values?: unknown[] };

// A pool that records what runs on it and which connections are still checked out.
function fakePool(options: { failReset?: boolean } = {}) {
  const calls: Call[] = [];
  const state = { open: 0, destroyed: 0 };
  const pool = {
    async connect() {
      state.open++;
      return {
        async query(text: string, values?: unknown[]) {
          calls.push(values ? { text, values } : { text });
          if (options.failReset && text.startsWith('RESET')) throw new Error('connection lost');
          return { rows: [] };
        },
        release(destroy?: boolean) {
          state.open--;
          if (destroy) state.destroyed++;
        },
      };
    },
    async query(text: string) {
      calls.push({ text });
      return { rows: [] };
    },
    marker: 'kept',
  };
  return { pool: pool as unknown as Pool, calls, state };
}

const runAs = (authEnabled: boolean, req: object, run: () => Promise<unknown>) =>
  new Promise<{ status: number | undefined; result: unknown }>((resolve, reject) => {
    let status: number | undefined;
    const res = {
      status(code: number) {
        status = code;
        return res;
      },
      json() {
        resolve({ status, result: undefined });
      },
    };
    userScope(authEnabled)(req as never, res as never, () => {
      run().then((result) => resolve({ status, result }), reject);
    });
  });

test('a request runs its queries as the signed-in user and the user is reset on release', async () => {
  const { pool, calls, state } = fakePool();
  const scoped = scopedPool(pool);
  await runAs(true, { path: '/x', user: { id: 'user-a' } }, async () => {
    assert.equal(currentUserId(), 'user-a');
    await scoped.query('SELECT 1');
  });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(
    calls.map((c) => c.text),
    ['SELECT set_config($1, $2, false)', 'SELECT 1', 'RESET app.user_id'],
  );
  assert.deepEqual(calls[0]?.values, ['app.user_id', 'user-a']);
  assert.equal(state.open, 0);
  assert.equal(state.destroyed, 0);
});

test('a connection that cannot be reset is destroyed, not pooled', async () => {
  const { pool, state } = fakePool({ failReset: true });
  await runAs(true, { path: '/x', user: { id: 'user-a' } }, async () => {
    const client = await scopedPool(pool).connect();
    client.release();
  });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(state.destroyed, 1);
  assert.equal(state.open, 0);
});

test('outside a request the plain pool is used and nothing is set', async () => {
  const { pool, calls } = fakePool();
  await scopedPool(pool).query('SELECT 1');
  assert.deepEqual(
    calls.map((c) => c.text),
    ['SELECT 1'],
  );
  assert.equal((scopedPool(pool) as unknown as { marker: string }).marker, 'kept');
});

test('with the sign-in on, a request with no user is refused; the health check is not', async () => {
  const refused = await runAs(true, { path: '/notes' }, async () => 'ran');
  assert.equal(refused.status, 401);
  const health = await runAs(true, { path: '/health' }, async () => currentUserId());
  assert.equal(health.result, undefined);
});

test('with the sign-in off (local run), every request is the local user', async () => {
  const local = await runAs(false, { path: '/x' }, async () => currentUserId());
  assert.equal(local.result, LOCAL_USER_ID);
});

test('a pool without connect (a test double) is returned as it is', () => {
  const double = { query: async () => ({ rows: [] }) } as unknown as Pool;
  assert.equal(scopedPool(double), double);
});

test('a fixed user runs every query as that user, in or out of a request (the jobs and the Kakao skill, #444)', async () => {
  const { pool, calls, state } = fakePool();
  const owner = scopedPool(pool, 'owner-1');
  await owner.query('SELECT 1');
  const client = await owner.connect();
  await client.query('SELECT 2');
  client.release();
  await new Promise((resolve) => setImmediate(resolve));
  const sets = calls.filter((c) => c.text.startsWith('SELECT set_config'));
  assert.equal(sets.length, 2);
  assert.ok(sets.every((c) => c.values?.[1] === 'owner-1'));
  assert.equal(state.open, 0);
});

test('while the database role skips row-level security only the owner is let in (#444)', async () => {
  const rule = { ownerUserId: 'owner', isolated: false };
  const other = await runAsAccess(rule, { path: '/ledger/entries', user: { id: 'user-b' } });
  assert.equal(other.status, 403);
  const owner = await runAsAccess(rule, { path: '/ledger/entries', user: { id: 'owner' } });
  assert.equal(owner.status, undefined);
  const isolated = { ownerUserId: 'owner', isolated: true };
  assert.equal(
    (await runAsAccess(isolated, { path: '/ledger/entries', user: { id: 'user-b' } })).status,
    undefined,
  );
});

// #570: the single-owner routes are guarded at their mounts, so any spelling Express routes there is checked.
test('the KakaoTalk, Level and restore routes are the owner’s alone, in any letter case', async () => {
  const pool = {
    query: async () => ({ rows: [], rowCount: 0 }),
  } as unknown as Pool;
  const asHeader: express.RequestHandler = (req, _res, next) => {
    (req as { user?: unknown }).user = { id: String(req.headers['x-test-user']) };
    next();
  };
  await withApi(
    pool,
    async (call) => {
      for (const [path, method] of [
        ['/api/kakao/connection', 'GET'],
        ['/api/Kakao/connection', 'GET'],
        ['/api/level', 'GET'],
        ['/api/LEVEL/', 'GET'],
        ['/api/level/plan', 'POST'],
        ['/api/backup/restore', 'POST'],
        ['/api/Backup/Restore', 'POST'],
      ] as const) {
        const other = await call(path, { method, headers: { 'x-test-user': 'user-b' } });
        assert.equal(other.status, 403, `${method} ${path}`);
        const owner = await call(path, { method, headers: { 'x-test-user': 'owner' } });
        assert.notEqual(owner.status, 403, `${method} ${path}`);
      }
    },
    { auth: asHeader, access: { ownerUserId: 'owner', isolated: true } },
  );
});

test('a request knows whether it is the owner’s', async () => {
  const isolated = { ownerUserId: 'owner', isolated: true };
  const owns = async (id: string) => {
    let owner: boolean | undefined;
    await new Promise<void>((resolve) => {
      userScope(true, isolated)({ path: '/x', user: { id } } as never, {} as never, () => {
        owner = currentIsOwner();
        resolve();
      });
    });
    return owner;
  };
  assert.equal(await owns('owner'), true);
  assert.equal(await owns('user-b'), false);
});

test('the server refuses to start without an owner when the role skips row-level security (#444)', async () => {
  const pool = (isolated: boolean) =>
    ({ query: async () => ({ rows: [{ isolated }] }) }) as unknown as Pool;
  await assert.rejects(accessFromEnv(pool(false), {}), /OWNER_USER_ID is required/);
  assert.deepEqual(await accessFromEnv(pool(false), { OWNER_USER_ID: 'o' }), {
    ownerUserId: 'o',
    isolated: false,
  });
  assert.deepEqual(await accessFromEnv(pool(true), {}), { ownerUserId: undefined, isolated: true });
});

test('a read tool runs as the user its call names, and a call for another user is refused while the role skips RLS', async () => {
  const seen: Array<string | undefined> = [];
  const make = (access: 'read' | 'write') => ({
    access,
    run: async () => {
      seen.push(currentUserId());
      return { result: 'ok' };
    },
  });
  type Run = (input: unknown, context: unknown) => Promise<unknown>;
  const [read, write] = toolsAsCaller([make('read'), make('write')]);
  const context = { db: {}, caller: { owner: 'user-7' } };
  await (read?.run as unknown as Run)({}, context);
  await (write?.run as unknown as Run)({}, context);
  assert.deepEqual(seen, ['user-7', undefined], 'a write tool gets its user from its transaction');
  const rule = { ownerUserId: 'owner', isolated: false };
  const [guarded, guardedWrite] = toolsAsCaller([make('read'), make('write')], rule);
  assert.throws(() => (guarded?.run as unknown as Run)({}, context), /no access/);
  assert.throws(() => (guardedWrite?.run as unknown as Run)({}, context), /no access/);
  await (guarded?.run as unknown as Run)({}, { db: {}, caller: { owner: 'owner' } });
});

function runAsAccess(access: { ownerUserId: string; isolated: boolean }, req: object) {
  return new Promise<{ status: number | undefined }>((resolve) => {
    let status: number | undefined;
    const res = {
      status(code: number) {
        status = code;
        return res;
      },
      json() {
        resolve({ status });
      },
    };
    userScope(true, access)(req as never, res as never, () => resolve({ status }));
  });
}
