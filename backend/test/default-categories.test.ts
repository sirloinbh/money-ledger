import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Request, Response } from 'express';

import {
  defaultCategories,
  seedCategoriesOnFirstRequest,
} from '../src/ledger/default-categories.js';
import { runAsUser } from '../src/user-scope.js';

const next = () => {
  const calls: unknown[] = [];
  return { calls, fn: (error?: unknown) => calls.push(error) };
};
const run = (
  handler: ReturnType<typeof seedCategoriesOnFirstRequest>,
  userId: string | undefined,
) => {
  const done = next();
  const call = () => handler({} as Request, {} as Response, done.fn);
  if (userId === undefined) call();
  else runAsUser(userId, call);
  return done;
};

test('the defaults are seeded once per person and process, in one statement', async () => {
  const statements: unknown[][] = [];
  const pool = {
    async query(_text: string, values?: unknown[]) {
      statements.push(values ?? []);
      return { rows: [] };
    },
  };
  const handler = seedCategoriesOnFirstRequest(pool as never);
  const first = run(handler, 'user-1');
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(first.calls, [undefined]);
  assert.equal(statements.length, 1);
  assert.equal((statements[0]?.[0] as string[]).length, defaultCategories.length);
  assert.equal((statements[0]?.[1] as string[]).length, defaultCategories.length);

  run(handler, 'user-1');
  assert.equal(statements.length, 1, 'the same person is not seeded again');
  run(handler, 'user-2');
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(statements.length, 2);
  run(handler, undefined);
  assert.equal(statements.length, 2, 'a request with no user seeds nothing');
});

test('a failed seed passes the error on and is tried again on the next request', async () => {
  let fail = true;
  let attempts = 0;
  const pool = {
    async query() {
      attempts++;
      if (fail) throw new Error('database down');
      return { rows: [] };
    },
  };
  const handler = seedCategoriesOnFirstRequest(pool as never);
  const first = run(handler, 'user-1');
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal((first.calls[0] as Error).message, 'database down');
  fail = false;
  const second = run(handler, 'user-1');
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(second.calls, [undefined]);
  assert.equal(attempts, 2);
});
