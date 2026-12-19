import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Pool } from 'pg';

import { listPeople, recordPersonOnFirstRequest } from '../src/people.js';
import { forEachPerson, ownerOnlyMessenger } from '../src/per-person.js';
import { currentUserId, runAsUser } from '../src/user-scope.js';

// #539 A job runs once per person; one person's failure never stops the others.

const info = { id: 'job-1', queue: 'q', attempt: 1, requestId: null };

test('the handler runs once for each person, as that person', async () => {
  const seen: (string | undefined)[] = [];
  const queue = forEachPerson(
    {
      name: 'q',
      schedule: '0 1 * * *',
      handler: () => Promise.resolve(void seen.push(currentUserId())),
    },
    () => Promise.resolve(['a', 'b', 'c']),
  );
  assert.equal(queue.schedule, '0 1 * * *', 'the rest of the queue is kept');
  await queue.handler({}, info);
  assert.deepEqual(seen, ['a', 'b', 'c']);
});

test('a failed person is logged, the others still run, and the job fails at the end', async () => {
  const ran: string[] = [];
  const logged: Record<string, unknown>[] = [];
  const queue = forEachPerson(
    {
      name: 'q',
      handler: () => {
        const who = currentUserId() ?? '';
        ran.push(who);
        return who === 'b' ? Promise.reject(new Error('boom')) : Promise.resolve();
      },
    },
    () => Promise.resolve(['a', 'b', 'c']),
    (line) => logged.push(line),
  );
  await assert.rejects(queue.handler({}, info), /q failed for 1 person/);
  assert.deepEqual(ran, ['a', 'b', 'c']);
  assert.equal(logged.length, 1);
  assert.equal(logged[0]?.['message'], 'boom');
  assert.equal(JSON.stringify(logged).includes('"b"'), false, 'the log does not name the person');
});

test('listPeople: only the owner while the role skips row-level security, else the owner first and everyone once', async () => {
  const pool = {
    query: () =>
      Promise.resolve({ rows: [{ user_id: 'b' }, { user_id: 'owner' }, { user_id: 'c' }] }),
  } as unknown as Pool;
  assert.deepEqual(await listPeople(pool, { ownerUserId: 'owner', isolated: false }), ['owner']);
  assert.deepEqual(await listPeople(pool, { ownerUserId: 'owner', isolated: true }), [
    'owner',
    'b',
    'c',
  ]);
});

test('a person is recorded once per process, and a failed write is tried again', async () => {
  const writes: unknown[] = [];
  let fail = true;
  const pool = {
    query: (_sql: string, values: unknown[]) => {
      writes.push(values[0]);
      if (fail) {
        fail = false;
        return Promise.reject(new Error('down'));
      }
      return Promise.resolve({ rows: [] });
    },
  } as unknown as Pool;
  const handler = recordPersonOnFirstRequest(pool);
  const call = () =>
    runAsUser(
      'user-a',
      () =>
        new Promise<unknown>((resolve) => {
          handler({} as never, {} as never, (error?: unknown) => resolve(error));
        }),
    );
  assert.match(String(await call()), /down/);
  assert.equal(await call(), undefined);
  assert.equal(await call(), undefined);
  assert.deepEqual(writes, ['user-a', 'user-a'], 'written twice (one retry), then remembered');
});

test("a notice goes out through the owner's KakaoTalk only for the owner (user choice C)", async () => {
  const sent: string[] = [];
  const messenger = ownerOnlyMessenger(
    { send: () => Promise.resolve(void sent.push(currentUserId() ?? 'none')) },
    'owner',
  );
  const template = { object_type: 'text', text: 't', link: {} } as never;
  await runAsUser('other', () => messenger.send(template));
  await runAsUser('owner', () => messenger.send(template));
  await messenger.send(template);
  assert.deepEqual(sent, ['owner', 'none']);
});
