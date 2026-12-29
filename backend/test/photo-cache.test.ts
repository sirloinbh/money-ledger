import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createAuthMiddleware } from '@sirloinbh/auth-client';
import type { Pool } from 'pg';

import { createApp } from '../src/app.js';
import { memoryStorage } from '../src/storage.js';
import { listen } from './helpers.js';

// #629 A browser keeps a receipt photo but asks before every use: unchanged is a 304, signed out is a 401. A fake
// sign-in service and a fake pool, so this runs without a database.
const key = 'receipts/3/a.jpg';
const bytes = Buffer.from([0xff, 0xd8, 0xff, 1, 2, 3]);
const cookie = 'sirloinbh.session_token=good';

test('an unchanged photo is a 304, and a signed-out browser gets 401', async () => {
  const memory = memoryStorage();
  await memory.put(key, bytes, 'image/jpeg');
  let reads = 0;
  const photoStorage = {
    ...memory,
    get: (name: string) => {
      reads += 1;
      return memory.get(name);
    },
  };
  const row = { id: 7, entry_id: 3, storage_key: key, content_type: 'image/jpeg', byte_size: 6 };
  const pool = {
    query: async (sql: string) => ({
      rows: sql.startsWith('SELECT * FROM ledger_entry_photos') ? [row] : [],
    }),
  } as unknown as Pool;
  const auth = createAuthMiddleware({
    authUrl: 'http://shared-auth-api:3110',
    fetch: async (_url, init) => {
      const sent = (init?.['headers'] as Record<string, string> | undefined)?.['cookie'] ?? '';
      const user = { id: 'u1', email: 'me@example.com', name: 'Me', image: null };
      return { ok: true, status: 200, json: async () => (sent.includes(cookie) ? { user } : null) };
    },
  });
  const { server, port } = await listen(createApp(pool, { auth, photoStorage }));
  // Node's fetch adds `no-cache` (a forced reload) next to a hand-written if-none-match; a browser that checks its copy
  // sends max-age=0.
  const view = (headers: Record<string, string>) =>
    fetch(`http://127.0.0.1:${port}/api/ledger/entries/3/photos/7`, {
      headers: { 'cache-control': 'max-age=0', ...headers },
    });
  try {
    const first = await view({ cookie });
    assert.equal(first.status, 200);
    assert.equal(first.headers.get('cache-control'), 'private, no-cache');
    assert.deepEqual(Buffer.from(await first.arrayBuffer()), bytes);
    const etag = first.headers.get('etag') ?? '';
    assert.match(etag, /^"[0-9a-f]{64}"$/);

    const again = await view({ cookie, 'if-none-match': etag });
    assert.equal(again.status, 304);
    assert.equal((await again.arrayBuffer()).byteLength, 0);
    assert.equal(reads, 1, 'the 304 does not read the storage');
    assert.equal((await view({ cookie, 'if-none-match': '"other"' })).status, 200);

    // Signed out, with the copy still in the browser: the server is asked and refuses.
    for (const headers of [{}, { cookie: 'sirloinbh.session_token=bad' }]) {
      const out = await view({ ...headers, 'if-none-match': etag });
      assert.equal(out.status, 401);
      assert.deepEqual(await out.json(), { error: 'unauthorized' });
    }

    // The file is gone from the storage: a 404 that a later 304 cannot stand for.
    await memory.delete(key);
    const gone = await view({ cookie });
    assert.equal(gone.status, 404);
    assert.notEqual(gone.headers.get('etag'), etag);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
