import assert from 'node:assert/strict';
import { test } from 'node:test';

import express from 'express';
import type { Pool } from 'pg';

import { cardImportRouter } from '../src/ledger/card-import.js';

// #558: a file that is clearly not a sheet is refused by its bytes, before the reader sees it.
test('the card import refuses a picture or a PDF without reading it', async (t) => {
  let read = 0;
  const app = express();
  const readSheet = () => {
    read += 1;
    return [];
  };
  app.use('/card', cardImportRouter({} as Pool, { readSheet }));
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(() => void server.close());
  const { port } = server.address() as { port: number };
  for (const body of ['%PDF-1.7 usage.xls', 'GIF89a usage.xls']) {
    const response = await fetch(`http://127.0.0.1:${port}/card/preview?kind=domestic`, {
      method: 'POST',
      headers: { 'content-type': 'application/vnd.ms-excel' },
      body,
    });
    assert.equal(response.status, 422, body);
  }
  assert.equal(read, 0);
});
