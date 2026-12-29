import assert from 'node:assert/strict';
import { test } from 'node:test';

import express from 'express';
import { Pool } from 'pg';

import { cardImportRouter } from '../src/ledger/card-import.js';
import { isGeneratedMemo } from '../src/ledger/card-import-parse.js';
import { must } from './must.js';
import { testDatabase } from './test-database.js';

const url = await testDatabase();

// The file reader is replaced by JSON here: the sheet logic is what this file tests.
const readSheet = (file: Buffer) => JSON.parse(file.toString('utf8')) as string[][];
const row = (when: string, approval: string, shop: string, amount: string, cancel = '') => [
  when,
  approval,
  '9876',
  shop,
  '1234567890',
  '일시불',
  '',
  amount,
  cancel,
  '2026.02.10',
];
const sheet = (...rows: string[][]) => [['(2026.01.01 ~ 2026.01.31)'], ['h'], ...rows];

async function start(pool: Pool, t: { after: (fn: () => Promise<void>) => void }) {
  const app = express();
  app.use('/card', cardImportRouter(pool, { readSheet }));
  const server = await new Promise<import('node:http').Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  t.after(() => new Promise<void>((resolve) => void server.close(() => resolve())));
  const port = (server.address() as { port: number }).port;
  return async (path: string, body: string, query = 'kind=domestic') => {
    const response = await fetch(`http://127.0.0.1:${port}/card/${path}?${query}`, {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream' },
      body,
    });
    return { status: response.status, data: (await response.json()) as Record<string, unknown> };
  };
}

test(
  'card import saves, updates and removes entries by approval number',
  { skip: !url },
  async (t) => {
    const pool = new Pool({ connectionString: url });
    t.after(() => pool.end());
    await pool.query('TRUNCATE ledger_entries RESTART IDENTITY CASCADE');
    const send = await start(pool, t);
    const entries = async () =>
      (
        await pool.query<{ line: string }>(
          `SELECT concat_ws(' ', entry_date, amount, merchant, source_card, source_ref, memo) AS line
         FROM ledger_entries ORDER BY id`,
        )
      ).rows.map((r) => r.line.trim());

    const first = JSON.stringify(
      sheet(
        row('01.05 10:00:00', '111', '스타벅스', '4,500'),
        row('01.06 10:00:00', '222', '식당', '20,000'),
        row('01.07 10:00:00', '333', '취소건', '5,000', '5,000'),
      ),
    );
    const preview = await send('preview', first);
    assert.equal(preview.status, 200);
    assert.deepEqual(
      (preview.data['rows'] as { action: string }[]).map((r) => r.action),
      ['new', 'new', 'skipped'],
    );
    assert.deepEqual(await entries(), [], 'a preview saves nothing');

    assert.deepEqual((await send('import', first)).data, {
      added: 2,
      updated: 0,
      removed: 0,
      unchanged: 0,
      skipped: 1,
    });
    assert.deepEqual(await entries(), [
      '2026-01-05 4500 스타벅스 9876 111',
      '2026-01-06 20000 식당 9876 222',
    ]);

    // The same file again adds nothing.
    assert.deepEqual((await send('import', first)).data, {
      added: 0,
      updated: 0,
      removed: 0,
      unchanged: 2,
      skipped: 1,
    });

    // A newer file: 111 is partly cancelled, 222 is fully cancelled.
    const second = JSON.stringify(
      sheet(
        row('01.05 10:00:00', '111', '스타벅스', '4,500', '1,000'),
        row('01.06 10:00:00', '222', '식당', '20,000', '20,000'),
      ),
    );
    assert.deepEqual((await send('import', second)).data, {
      added: 0,
      updated: 1,
      removed: 1,
      unchanged: 0,
      skipped: 0,
    });
    assert.deepEqual(await entries(), ['2026-01-05 3500 스타벅스 9876 111']);
  },
);

test(
  'a hand-entered expense with the same date and amount is a duplicate candidate',
  { skip: !url },
  async (t) => {
    const pool = new Pool({ connectionString: url });
    t.after(() => pool.end());
    await pool.query('TRUNCATE ledger_entries RESTART IDENTITY CASCADE');
    await pool.query(
      `INSERT INTO ledger_entries (entry_date, kind, amount, merchant) VALUES ('2026-01-05', 'expense', 4500, '커피')`,
    );
    const send = await start(pool, t);
    const file = JSON.stringify(sheet(row('01.05 10:00:00', '111', '스타벅스', '4,500')));
    const preview = await send('preview', file);
    assert.equal(must((preview.data['rows'] as { candidate: boolean }[])[0]).candidate, true);
    assert.equal((await send('import', file)).data['skipped'], 1);
    assert.equal(
      (await send('import', file, 'kind=domestic&skipCandidates=false')).data['added'],
      1,
    );
    assert.equal((await pool.query('SELECT 1 FROM ledger_entries')).rowCount, 2);
  },
);

test(
  'one hand-entered expense flags one of two equal payments (#573)',
  { skip: !url },
  async (t) => {
    const pool = new Pool({ connectionString: url });
    t.after(() => pool.end());
    await pool.query('TRUNCATE ledger_entries RESTART IDENTITY CASCADE');
    await pool.query(
      `INSERT INTO ledger_entries (entry_date, kind, amount, merchant) VALUES ('2026-01-05', 'expense', 4500, '커피')`,
    );
    const send = await start(pool, t);
    const file = JSON.stringify(
      sheet(
        row('01.05 09:00:00', '110', '취소건', '4,500', '4,500'),
        row('01.05 10:00:00', '111', '스타벅스', '4,500'),
        row('01.05 15:00:00', '222', '스타벅스', '4,500'),
      ),
    );
    const candidates = async () =>
      ((await send('preview', file)).data['rows'] as { candidate: boolean }[]).map(
        (r) => r.candidate,
      );
    assert.deepEqual(await candidates(), [false, true, false]);
    assert.equal((await send('import', file)).data['added'], 1);
    // The same file again: 222 is known now, and 111 is still the one already typed.
    assert.deepEqual(await candidates(), [false, true, false]);
    assert.equal((await send('import', file)).data['added'], 0);
    assert.equal((await pool.query('SELECT 1 FROM ledger_entries')).rowCount, 2);
  },
);

test(
  'a split entry is left alone by an update or a removal and the rest still saves',
  { skip: !url },
  async (t) => {
    const pool = new Pool({ connectionString: url });
    t.after(() => pool.end());
    await pool.query('TRUNCATE ledger_entries RESTART IDENTITY CASCADE');
    const send = await start(pool, t);
    const first = JSON.stringify(
      sheet(
        row('01.05 10:00:00', '111', '마트', '10,000'),
        row('01.06 10:00:00', '222', '식당', '20,000'),
        row('01.07 10:00:00', '333', '카페', '3,000'),
      ),
    );
    assert.equal((await send('import', first)).data['added'], 3);
    const { rows: categories } = await pool.query<{ id: number }>(
      "SELECT id FROM ledger_categories WHERE kind = 'expense' ORDER BY id LIMIT 2",
    );
    const { rows: split } = await pool.query<{ id: number }>(
      "SELECT id FROM ledger_entries WHERE source_ref = '111'",
    );
    await pool.query(
      'INSERT INTO ledger_entry_splits (entry_id, position, category_id, amount) VALUES ($1, 1, $2, 6000), ($1, 2, $3, 4000)',
      [must(split[0]).id, must(categories[0]).id, must(categories[1]).id],
    );
    // 111 is partly cancelled (split entry: left alone), 222 fully cancelled (removed), 333 changes (updated).
    const second = JSON.stringify(
      sheet(
        row('01.05 10:00:00', '111', '마트', '10,000', '1,000'),
        row('01.06 10:00:00', '222', '식당', '20,000', '20,000'),
        row('01.07 10:00:00', '333', '카페', '3,000', '500'),
      ),
    );
    const preview = await send('preview', second);
    assert.deepEqual(
      (preview.data['rows'] as { action: string }[]).map((r) => r.action),
      ['split', 'remove', 'update'],
    );
    const result = await send('import', second);
    assert.equal(result.status, 200);
    assert.deepEqual(result.data, {
      added: 0,
      updated: 1,
      removed: 1,
      unchanged: 0,
      skipped: 1,
    });
    const { rows } = await pool.query<{ source_ref: string; amount: string }>(
      'SELECT source_ref, amount::text FROM ledger_entries ORDER BY id',
    );
    assert.deepEqual(rows, [
      { source_ref: '111', amount: '10000' },
      { source_ref: '333', amount: '2500' },
    ]);
  },
);

test(
  'a file that repeats a card and approval number is refused by line',
  { skip: !url },
  async (t) => {
    const pool = new Pool({ connectionString: url });
    t.after(() => pool.end());
    await pool.query('TRUNCATE ledger_entries RESTART IDENTITY CASCADE');
    const send = await start(pool, t);
    const file = JSON.stringify(
      sheet(
        row('01.05 10:00:00', '111', '마트', '10,000'),
        row('01.06 10:00:00', '111', '식당', '20,000'),
      ),
    );
    const preview = await send('preview', file);
    assert.equal(preview.status, 200);
    assert.equal(must((preview.data['problems'] as { line: number }[])[0]).line, 4);
    const result = await send('import', file);
    assert.equal(result.status, 422);
    assert.equal((await pool.query('SELECT 1 FROM ledger_entries')).rowCount, 0);
  },
);

test(
  'new entries carry the chosen card type and an update keeps an edited one',
  { skip: !url },
  async (t) => {
    const pool = new Pool({ connectionString: url });
    t.after(() => pool.end());
    await pool.query('TRUNCATE ledger_entries RESTART IDENTITY CASCADE');
    const send = await start(pool, t);
    const first = JSON.stringify(sheet(row('01.05 10:00:00', '111', '마트', '10,000')));
    assert.equal((await send('import', first)).data['added'], 1);
    const second = JSON.stringify(sheet(row('01.06 10:00:00', '222', '식당', '20,000')));
    assert.equal(
      (await send('import', second, 'kind=domestic&paymentMethod=debit_card')).data['added'],
      1,
    );
    const methods = () =>
      pool
        .query<{ source_ref: string; payment_method: string | null }>(
          'SELECT source_ref, payment_method FROM ledger_entries ORDER BY id',
        )
        .then((r) => r.rows);
    assert.deepEqual(await methods(), [
      { source_ref: '111', payment_method: 'credit_card' },
      { source_ref: '222', payment_method: 'debit_card' },
    ]);
    // The person changes 111 to cash; a newer file that changes its amount keeps that.
    await pool.query("UPDATE ledger_entries SET payment_method = 'cash' WHERE source_ref = '111'");
    const newer = JSON.stringify(sheet(row('01.05 10:00:00', '111', '마트', '10,000', '1,000')));
    assert.equal((await send('import', newer)).data['updated'], 1);
    assert.equal(must((await methods())[0]).payment_method, 'cash');
    assert.equal((await send('import', first, 'kind=domestic&paymentMethod=cash')).status, 422);
  },
);

test('bad requests are refused with a message', { skip: !url }, async (t) => {
  const pool = new Pool({ connectionString: url });
  t.after(() => pool.end());
  const send = await start(pool, t);
  assert.equal((await send('import', '')).status, 422);
  assert.equal((await send('import', '[]', 'kind=other')).status, 422);
  assert.equal((await send('import', 'not json')).status, 422);
  assert.equal((await send('import', JSON.stringify([['x']]))).status, 422);
});

test('a memo is generated when it is empty or written by an import (#575)', () => {
  for (const memo of [
    '',
    'Installment',
    'Installment 3 months',
    '할부',
    '할부 3개월',
    'Foreign',
    'Foreign USD12.34',
    '해외 JPY1,200',
  ])
    assert.equal(isGeneratedMemo(memo), true, memo);
  for (const memo of ['dinner with parents', 'Installment 3 months, for Mom', 'Foreign trip'])
    assert.equal(isGeneratedMemo(memo), false, memo);
});

test('importing again keeps a note the person typed (#575)', { skip: !url }, async (t) => {
  const pool = new Pool({ connectionString: url });
  t.after(() => pool.end());
  await pool.query('TRUNCATE ledger_entries RESTART IDENTITY CASCADE');
  const send = await start(pool, t);
  const file = (cancel = '') =>
    JSON.stringify(
      sheet(
        row('01.05 10:00:00', '111', '식당', '30,000', cancel),
        row('01.06 10:00:00', '222', '마트', '20,000'),
      ),
    );
  const memos = async () =>
    (await pool.query('SELECT source_ref, amount::text, memo FROM ledger_entries ORDER BY id'))
      .rows as unknown[];
  assert.equal((await send('import', file())).data['added'], 2);
  await pool.query(
    "UPDATE ledger_entries SET memo = 'dinner with parents, reimbursed' WHERE source_ref = '111'",
  );
  // An older import wrote this one: it follows the file.
  await pool.query("UPDATE ledger_entries SET memo = '할부 3개월' WHERE source_ref = '222'");

  const again = await send('import', file());
  assert.equal(again.data['unchanged'], 1);
  assert.equal(again.data['updated'], 1);
  assert.deepEqual(await memos(), [
    { source_ref: '111', amount: '30000', memo: 'dinner with parents, reimbursed' },
    { source_ref: '222', amount: '20000', memo: '' },
  ]);

  // A newer file changes the amount; the note stays.
  assert.equal((await send('import', file('5,000'))).data['updated'], 1);
  assert.deepEqual((await memos())[0], {
    source_ref: '111',
    amount: '25000',
    memo: 'dinner with parents, reimbursed',
  });
});
