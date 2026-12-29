import assert from 'node:assert/strict';
import { test } from 'node:test';

import { Pool } from 'pg';

import { createApp } from '../src/app.js';
import { listen, runMigration, withApi } from './helpers.js';
import { must } from './must.js';
import { testDatabase } from './test-database.js';

// #390 This file's own copy of the test DB (undefined without TEST_DATABASE_URL: the DB tests are skipped).
const url = await testDatabase();

type Account = {
  id: number;
  depositsMade: number;
  deposited: number;
  expectedInterest: number;
  maturityDate: string;
  nextDeposit: string | null;
  finished: boolean;
  interestPaid: number | null;
  goals: { id: number; name: string }[];
};

// Requires a dedicated test DB with database/migrations applied. Skipped (not passed) without it.
test('installment savings against the real database', { skip: !url }, async (t) => {
  const pool = new Pool({ connectionString: url });
  t.after(() => pool.end());

  let assetId = 0;
  const reset = async (balance = 500_000) => {
    await pool.query('TRUNCATE ledger_categories, portfolio_assets RESTART IDENTITY CASCADE');
    await runMigration(pool, '002_ledger_categories.sql');
    await runMigration(pool, '061_installment_savings.sql');
    const asset = await pool.query<{ id: number }>(
      `INSERT INTO portfolio_assets (name, asset_type, currency, value_krw)
       VALUES ('Savings account', 'cash', 'KRW', $1) RETURNING id`,
      [balance],
    );
    assetId = must(asset.rows[0]).id;
  };
  const balance = async () =>
    Number(
      must(
        (
          await pool.query<{ v: string }>(
            'SELECT value_krw::text AS v FROM portfolio_assets WHERE id = $1',
            [assetId],
          )
        ).rows[0],
      ).v,
    );
  const call = async (
    path: string,
    init: { method?: string; body?: unknown } = {},
    today = '2026-11-15',
  ) => {
    let result: { status: number; data: Record<string, unknown> } | undefined;
    await withApi(
      pool,
      async (api) => {
        result = await api(path, init);
      },
      { today: () => today },
    );
    return result!;
  };
  const create = async (body: Record<string, unknown> = {}) => {
    const response = await call('/api/ledger/savings', {
      method: 'POST',
      body: {
        name: 'Date savings',
        monthlyAmount: 100_000,
        depositDay: 10,
        startMonth: '2026-11',
        termMonths: 12,
        annualRate: '12',
        interestType: 'simple',
        assetId,
        ...body,
      },
    });
    assert.equal(response.status, 201, JSON.stringify(response.data));
    return response.data['savings'] as Account;
  };
  const generate = async (today: string) => {
    const response = await call('/api/ledger/savings/generate', { method: 'POST' }, today);
    assert.equal(response.status, 200, JSON.stringify(response.data));
    return response.data['added'] as number;
  };
  const get = async (today = '2026-11-15') => {
    const response = await call('/api/ledger/savings', {}, today);
    assert.equal(response.status, 200);
    return must((response.data['savings'] as Account[])[0]);
  };
  const entries = async () =>
    (
      await pool.query<{ entry_date: string; kind: string; amount: string; memo: string }>(
        'SELECT entry_date, kind, amount::text, memo FROM ledger_entries ORDER BY entry_date, id',
      )
    ).rows.map((row) => `${row.entry_date} ${row.kind} ${row.memo} ${row.amount}`);
  const income = async () =>
    (
      await pool.query<{ kind: string; received_on: string; amount_krw: string }>(
        'SELECT kind, received_on, amount_krw::text FROM portfolio_income ORDER BY id',
      )
    ).rows.map((row) => `${row.kind} ${row.received_on} ${row.amount_krw}`);

  await t.test('deposits are transfers, added once, skipped months included', async () => {
    await reset();
    const account = await create();
    assert.equal(account.maturityDate, '2027-11-10');
    assert.equal(account.expectedInterest, 78_000);
    // Nov 15: November 10 is due; January 31 adds December and January too.
    assert.equal(await generate('2026-11-15'), 1);
    assert.equal(await generate('2027-01-31'), 2);
    assert.equal(await generate('2027-01-31'), 0);
    assert.deepEqual(await entries(), [
      '2026-11-10 transfer Date savings 100000',
      '2026-12-10 transfer Date savings 100000',
      '2027-01-10 transfer Date savings 100000',
    ]);
    assert.equal(await balance(), 800_000);
    const shown = must(await get('2027-01-31'));
    assert.equal(shown.depositsMade, 3);
    assert.equal(shown.deposited, 300_000);
    assert.equal(shown.nextDeposit, '2027-02-10');
  });

  await t.test('a deposit is not spending: summary, trend and reports skip it', async () => {
    await reset();
    await create();
    await generate('2026-11-30');
    const summary = await call('/api/ledger/summary?month=2026-11', {}, '2026-11-30');
    assert.equal(summary.status, 200);
    const totals = JSON.stringify(summary.data);
    assert.match(totals, /"expense":0/);
    assert.match(totals, /"income":0/);
    // It still shows in the entry list, as a transfer.
    const list = await call('/api/ledger/entries', {}, '2026-11-30');
    const kinds = (list.data['entries'] as { kind: string }[]).map((entry) => entry.kind);
    assert.deepEqual(kinds, ['transfer']);
  });

  await t.test('a transfer is not uncategorized, not editable and not exported', async () => {
    await reset();
    await create();
    await generate('2026-11-30');
    const id = must((await pool.query<{ id: number }>('SELECT id FROM ledger_entries')).rows[0]).id;
    // The classify list, and the Uncategorized filter of the entry list with its count (#577).
    for (const filter of ['uncategorized=true', 'category=none']) {
      const list = await call(`/api/ledger/entries?${filter}`, {}, '2026-11-30');
      assert.equal(list.status, 200);
      assert.deepEqual(list.data['entries'], [], filter);
      if (filter === 'category=none') assert.equal(list.data['total'], 0);
    }
    const edit = await call(`/api/ledger/entries/${id}`, {
      method: 'PUT',
      body: {
        date: '2026-11-10',
        kind: 'expense',
        amount: 5,
        categoryId: null,
        merchant: '',
        memo: '',
      },
    });
    assert.equal(edit.status, 409);
    const kind = await pool.query<{ kind: string }>(
      'SELECT kind FROM ledger_entries WHERE id = $1',
      [id],
    );
    assert.equal(must(kind.rows[0]).kind, 'transfer');
    // The CSV export (read raw, it is not JSON) has the header and no deposit row.
    const { server, port } = await listen(createApp(pool, { today: () => '2026-11-30' }));
    try {
      const response = await fetch(`http://127.0.0.1:${port}/api/ledger/entries/csv`);
      assert.equal(response.status, 200);
      const text = await response.text();
      assert.ok(!text.includes('Date savings'), text);
      // The export with the Uncategorized filter agrees with the list: the header only.
      const none = await fetch(`http://127.0.0.1:${port}/api/ledger/entries/csv?category=none`);
      assert.equal(none.status, 200);
      assert.equal((await none.text()).trim().split('\n').length, 1);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    // The database refuses a category on a transfer.
    await assert.rejects(
      pool.query(
        'UPDATE ledger_entries SET category_id = (SELECT min(id) FROM ledger_categories) WHERE id = $1',
        [id],
      ),
    );
  });

  await t.test('a day past the month end uses the last day', async () => {
    await reset();
    await create({ depositDay: 31, startMonth: '2026-11', termMonths: 4 });
    await generate('2027-02-28');
    assert.deepEqual(
      (await entries()).map((line) => line.slice(0, 10)),
      ['2026-11-30', '2026-12-31', '2027-01-31', '2027-02-28'],
    );
  });

  await t.test('two opens at the same time add a month once', async () => {
    await reset();
    await create();
    // Six at once, so the wait for the row lock happens for most of them; each must answer 200 and the month is added once (#490).
    const added = await Promise.all(Array.from({ length: 6 }, () => generate('2026-11-15')));
    assert.deepEqual(added.sort(), [0, 0, 0, 0, 0, 1]);
    assert.equal((await entries()).length, 1);
  });

  await t.test('maturity pays the interest once as income and finishes the account', async () => {
    await reset(0);
    await create({ termMonths: 3, annualRate: '12', interestType: 'simple' });
    // Three deposits (Nov, Dec, Jan); maturity is Feb 10: 100000 x 12 x 3 x 4 / 2400 = 6000.
    assert.equal(await generate('2027-02-09'), 3);
    assert.equal((await get('2027-02-09')).finished, false);
    assert.deepEqual(await income(), []);
    assert.equal(await generate('2027-02-10'), 1);
    assert.equal(await generate('2027-03-01'), 0);
    assert.deepEqual(await income(), ['interest 2027-02-10 6000']);
    assert.equal(await balance(), 306_000);
    const done = must(await get('2027-03-01'));
    assert.equal(done.finished, true);
    assert.equal(done.interestPaid, 6000);
    assert.equal(done.nextDeposit, null);
  });

  await t.test('compound interest and a 0% account', async () => {
    await reset(0);
    const compound = await create({ interestType: 'compound' });
    // 100000 x 1.01 x (1.01^12 - 1) / 0.01 - 1,200,000 = 80,932.8 → 80,933
    assert.equal(compound.expectedInterest, 80_933);
    await reset(0);
    const zero = await create({ annualRate: '0', termMonths: 2 });
    assert.equal(zero.expectedInterest, 0);
    await generate('2027-06-30');
    assert.deepEqual(await income(), []);
    assert.equal((await get('2027-06-30')).finished, true);
    assert.equal(await balance(), 200_000);
  });

  await t.test('a deposit of an account cannot be deleted, an orphan one can (#417)', async () => {
    await reset();
    await create();
    await generate('2026-11-30');
    const id = must((await pool.query<{ id: number }>('SELECT id FROM ledger_entries')).rows[0]).id;
    const refused = await call(`/api/ledger/entries/${id}`, { method: 'DELETE' }, '2026-11-30');
    assert.equal(refused.status, 409);
    assert.match(String(refused.data['error']), /Date savings/);
    assert.equal(await balance(), 600_000);
    assert.equal((await entries()).length, 1);
    // Once the account is removed the deposit is an ordinary entry again.
    const account = must(
      (await pool.query<{ id: number }>('SELECT id FROM ledger_savings')).rows[0],
    ).id;
    await call(`/api/ledger/savings/${account}`, { method: 'DELETE' }, '2026-11-30');
    const removed = await call(`/api/ledger/entries/${id}`, { method: 'DELETE' }, '2026-11-30');
    assert.equal(removed.status, 204);
  });

  await t.test('a deleted entry does not come back; a goal using the asset shows', async () => {
    await reset();
    await create();
    await pool.query(
      `INSERT INTO savings_goals (name, target_amount, target_date, source, asset_id, start_month)
       VALUES ('House', 10000000, '2030-01-01', 'asset', $1, '2026-11-01')`,
      [assetId],
    );
    await generate('2026-11-30');
    await pool.query('DELETE FROM ledger_entries');
    assert.equal(await generate('2026-11-30'), 0);
    const shown = must(await get('2026-11-30'));
    assert.equal(shown.depositsMade, 1);
    assert.deepEqual(
      shown.goals.map((goal) => goal.name),
      ['House'],
    );
  });

  await t.test('refuses a past first month, a non-cash asset and a missing asset', async () => {
    await reset();
    const base = {
      name: 'S',
      monthlyAmount: 1000,
      depositDay: 5,
      termMonths: 6,
      annualRate: '3',
      interestType: 'simple',
    };
    const past = await call('/api/ledger/savings', {
      method: 'POST',
      body: { ...base, startMonth: '2026-10', assetId },
    });
    assert.equal(past.status, 422);
    const debt = await pool.query<{ id: number }>(
      `INSERT INTO portfolio_assets (name, asset_type, currency, value_krw) VALUES ('Debt', 'debt', 'KRW', 5) RETURNING id`,
    );
    const wrongType = await call('/api/ledger/savings', {
      method: 'POST',
      body: { ...base, startMonth: '2026-11', assetId: must(debt.rows[0]).id },
    });
    assert.equal(wrongType.status, 422);
    const missing = await call('/api/ledger/savings', {
      method: 'POST',
      body: { ...base, startMonth: '2026-11', assetId: 999_999 },
    });
    assert.equal(missing.status, 422);
    const badRate = await call('/api/ledger/savings', {
      method: 'POST',
      body: { ...base, startMonth: '2026-11', assetId, annualRate: '150' },
    });
    assert.equal(badRate.status, 400);
  });

  await t.test('the fixed-cost generate call adds due deposits too', async () => {
    await reset();
    await create();
    const response = await call(
      '/api/ledger/fixed-costs/generate',
      { method: 'POST' },
      '2026-11-30',
    );
    assert.equal(response.data['added'], 1);
    assert.deepEqual(await entries(), ['2026-11-10 transfer Date savings 100000']);
  });
});
