import assert from 'node:assert/strict';
import { test } from 'node:test';

import { Pool } from 'pg';

import { runMigration, withApi } from './helpers.js';
import { must } from './must.js';
import { testDatabase } from './test-database.js';

// #389 This file's own copy of the test DB (undefined without TEST_DATABASE_URL: the DB tests are skipped).
const url = await testDatabase();

type Loan = {
  id: number;
  balance: number;
  paidMonths: number;
  paid: {
    month: string;
    interest: number;
    principalPaid: number;
    balanceAfter: number;
    entryId: number | null;
    adjusted: boolean;
  }[];
  schedule: {
    month: string;
    date: string;
    interest: number;
    principal: number;
    balanceAfter: number;
  }[];
};

// Requires a dedicated test DB with database/migrations applied. Skipped (not passed) without it.
test('loans against the real database', { skip: !url }, async (t) => {
  const pool = new Pool({ connectionString: url });
  t.after(() => pool.end());

  let assetId = 0;
  const reset = async (owed = 1_200_000) => {
    await pool.query('TRUNCATE ledger_categories, portfolio_assets RESTART IDENTITY CASCADE');
    await runMigration(pool, '002_ledger_categories.sql');
    await runMigration(pool, '060_loans.sql');
    const asset = await pool.query<{ id: number }>(
      `INSERT INTO portfolio_assets (name, asset_type, currency, value_krw)
       VALUES ('Home loan', 'debt', 'KRW', $1) RETURNING id`,
      [owed],
    );
    assetId = must(asset.rows[0]).id;
  };
  const owedNow = async () =>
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
  const create = async (body: Record<string, unknown>) => {
    const response = await call('/api/ledger/loans', {
      method: 'POST',
      body: {
        name: 'Home loan',
        principal: 1_200_000,
        annualRate: '12',
        repayment: 'equal_principal',
        termMonths: 12,
        paymentDay: 10,
        startMonth: '2026-11',
        debtAssetId: assetId,
        ...body,
      },
    });
    assert.equal(response.status, 201, JSON.stringify(response.data));
    return response.data['loan'] as Loan;
  };
  const generate = async (today: string) => {
    const response = await call('/api/ledger/loans/generate', { method: 'POST' }, today);
    assert.equal(response.status, 200, JSON.stringify(response.data));
    return response.data['added'] as number;
  };
  const get = async (today = '2026-11-15') => {
    const response = await call('/api/ledger/loans', {}, today);
    assert.equal(response.status, 200);
    return must((response.data['loans'] as Loan[])[0]);
  };
  const entries = async () =>
    (
      await pool.query<{ entry_date: string; amount: string; memo: string; name: string }>(
        `SELECT e.entry_date, e.amount::text, e.memo, c.name
         FROM ledger_entries e JOIN ledger_categories c ON c.id = e.category_id ORDER BY e.entry_date, e.id`,
      )
    ).rows.map((row) => `${row.entry_date} ${row.memo} ${row.amount}`);

  await t.test('equal principal: skipped months are added once, balance falls', async () => {
    await reset();
    await create({});
    // November 10 has passed by the first generate, so it is due.
    assert.equal(await generate('2027-01-31'), 3);
    assert.equal(await generate('2027-01-31'), 0);
    assert.deepEqual(await entries(), [
      '2026-11-10 Home loan 12000',
      '2026-12-10 Home loan 11000',
      '2027-01-10 Home loan 10000',
    ]);
    assert.equal(await owedNow(), 900_000);
    const loan = must(await get('2027-01-31'));
    assert.equal(loan.paidMonths, 3);
    assert.equal(loan.balance, 900_000);
    assert.equal(loan.schedule.length, 9);
    assert.equal(must(loan.schedule[0]).month, '2027-02');
    assert.equal(loan.schedule.at(-1)?.balanceAfter, 0);
  });

  await t.test(
    'a month is not added before its payment day, and two opens add it once',
    async () => {
      await reset();
      await create({});
      assert.equal(await generate('2026-11-09'), 0);
      const added = await Promise.all([generate('2026-11-10'), generate('2026-11-10')]);
      assert.deepEqual(added.sort(), [0, 1]);
      assert.equal((await entries()).length, 1);
    },
  );

  await t.test(
    'equal payment: a fixed payment, interest falls, the last month repays the rest',
    async () => {
      await reset(1_000_000);
      await create({ principal: 1_000_000, repayment: 'equal_payment' });
      const loan = must(await get());
      assert.equal(loan.schedule.length, 12);
      assert.equal(must(loan.schedule[0]).interest, 10_000);
      assert.equal(must(loan.schedule[0]).principal, 78_849);
      const total = loan.schedule.reduce((sum, row) => sum + row.principal, 0);
      assert.equal(total, 1_000_000);
      assert.equal(loan.schedule.at(-1)?.balanceAfter, 0);
      // Every payment but the last is the same within a won.
      const payments = loan.schedule.slice(0, 11).map((row) => row.interest + row.principal);
      assert.ok(Math.max(...payments) - Math.min(...payments) <= 1, payments.join(','));
    },
  );

  await t.test('interest only: no principal until the last month', async () => {
    await reset(1_000_000);
    await create({
      principal: 1_000_000,
      repayment: 'interest_only',
      annualRate: '6',
      termMonths: 3,
    });
    const loan = must(await get());
    assert.deepEqual(
      loan.schedule.map((row) => [row.interest, row.principal]),
      [
        [5000, 0],
        [5000, 0],
        [5000, 1_000_000],
      ],
    );
  });

  await t.test('a loan at 0% has no interest entries and still lowers the debt', async () => {
    await reset(1_000_000);
    await create({
      principal: 1_000_000,
      annualRate: '0',
      termMonths: 4,
      repayment: 'equal_payment',
    });
    assert.equal(await generate('2027-02-28'), 4);
    assert.deepEqual(await entries(), []);
    assert.equal(await owedNow(), 0);
    assert.equal(await generate('2027-12-31'), 0);
  });

  await t.test('the debt asset never goes below zero', async () => {
    await reset(50_000);
    await create({});
    await generate('2027-12-31');
    assert.equal(await owedNow(), 0);
  });

  await t.test('real amounts for the latest month change later months', async () => {
    await reset();
    const loan = await create({});
    await generate('2026-12-31');
    // Only the latest month (December) can be corrected.
    const old = await call(`/api/ledger/loans/${loan.id}/months/2026-11`, {
      method: 'PUT',
      body: { interest: 12_500, principal: 100_000 },
    });
    assert.equal(old.status, 409);
    const fixed = await call(`/api/ledger/loans/${loan.id}/months/2026-12`, {
      method: 'PUT',
      body: { interest: 11_500, principal: 120_000 },
    });
    assert.equal(fixed.status, 200, JSON.stringify(fixed.data));
    assert.deepEqual(await entries(), ['2026-11-10 Home loan 12000', '2026-12-10 Home loan 11500']);
    // 1,200,000 - 100,000 - 120,000
    assert.equal(await owedNow(), 980_000);
    const next = fixed.data['loan'] as Loan;
    assert.equal(next.balance, 980_000);
    assert.equal(must(next.paid[1]).adjusted, true);
    // January continues from the new balance: 10 months left → 98,000 principal, interest 9,800.
    assert.equal(await generate('2027-01-31'), 1);
    assert.equal((await entries()).at(-1), '2027-01-10 Home loan 9800');
    assert.equal(await owedNow(), 882_000);
    // More principal than what was owed is refused.
    const tooMuch = await call(`/api/ledger/loans/${loan.id}/months/2027-01`, {
      method: 'PUT',
      body: { interest: 1, principal: 99_999_999 },
    });
    assert.equal(tooMuch.status, 422);
  });

  await t.test('correcting a month that had no interest adds its entry (#418)', async () => {
    await reset();
    const loan = await create({ annualRate: '0', termMonths: 4, repayment: 'equal_payment' });
    await generate('2026-11-30');
    assert.deepEqual(await entries(), []);
    const fixed = await call(`/api/ledger/loans/${loan.id}/months/2026-11`, {
      method: 'PUT',
      body: { interest: 3_000, principal: 1_200_000 / 4 },
    });
    assert.equal(fixed.status, 200, JSON.stringify(fixed.data));
    assert.deepEqual(await entries(), ['2026-11-10 Home loan 3000']);
    assert.notEqual(must((fixed.data['loan'] as Loan).paid[0]).entryId, null);
    // Correcting again changes that entry instead of adding another.
    await call(`/api/ledger/loans/${loan.id}/months/2026-11`, {
      method: 'PUT',
      body: { interest: 3_500, principal: 300_000 },
    });
    assert.deepEqual(await entries(), ['2026-11-10 Home loan 3500']);
  });

  await t.test('an interest entry turned into income is not unlinked silently (#418)', async () => {
    await reset();
    const loan = await create({});
    await generate('2026-11-30');
    await pool.query(`UPDATE ledger_entries SET kind = 'income', category_id = NULL`);
    const refused = await call(`/api/ledger/loans/${loan.id}/months/2026-11`, {
      method: 'PUT',
      body: { interest: 11_000, principal: 100_000 },
    });
    assert.equal(refused.status, 409);
    assert.equal(must((await get('2026-11-30')).paid[0]).adjusted, false);
  });

  await t.test('a rate change applies to the months added after it', async () => {
    await reset();
    const loan = await create({});
    await generate('2026-11-30');
    const changed = await call(`/api/ledger/loans/${loan.id}`, {
      method: 'PATCH',
      body: { annualRate: '6' },
    });
    assert.equal(changed.status, 200, JSON.stringify(changed.data));
    await generate('2026-12-31');
    // November stayed at 12%; December: 1,100,000 owed at 6% → 5,500.
    assert.deepEqual(await entries(), ['2026-11-10 Home loan 12000', '2026-12-10 Home loan 5500']);
  });

  await t.test('a deleted entry does not come back; the loan ends after its term', async () => {
    await reset();
    await create({ termMonths: 2 });
    await generate('2026-11-30');
    await pool.query('DELETE FROM ledger_entries');
    assert.equal(await generate('2026-11-30'), 0);
    assert.equal(await generate('2026-12-31'), 1);
    assert.equal(await generate('2028-01-01'), 0);
    assert.equal(await owedNow(), 0);
    assert.equal((await get('2028-01-01')).schedule.length, 0);
  });

  await t.test('refuses a past first month, a non-debt asset and a missing asset', async () => {
    await reset();
    const base = {
      name: 'Loan',
      principal: 1000,
      annualRate: '3',
      repayment: 'equal_principal',
      termMonths: 3,
      paymentDay: 5,
    };
    const past = await call('/api/ledger/loans', {
      method: 'POST',
      body: { ...base, startMonth: '2026-10', debtAssetId: assetId },
    });
    assert.equal(past.status, 422);
    const cash = await pool.query<{ id: number }>(
      `INSERT INTO portfolio_assets (name, asset_type, currency, value_krw) VALUES ('Cash', 'cash', 'KRW', 5) RETURNING id`,
    );
    const wrongType = await call('/api/ledger/loans', {
      method: 'POST',
      body: { ...base, startMonth: '2026-11', debtAssetId: must(cash.rows[0]).id },
    });
    assert.equal(wrongType.status, 422);
    const missing = await call('/api/ledger/loans', {
      method: 'POST',
      body: { ...base, startMonth: '2026-11', debtAssetId: 999_999 },
    });
    assert.equal(missing.status, 422);
    const badRate = await call('/api/ledger/loans', {
      method: 'POST',
      body: { ...base, startMonth: '2026-11', debtAssetId: assetId, annualRate: '101' },
    });
    assert.equal(badRate.status, 400);
  });

  await t.test(
    'the fixed-cost generate call and the daily path add due loan months too',
    async () => {
      await reset();
      await create({});
      const response = await call(
        '/api/ledger/fixed-costs/generate',
        { method: 'POST' },
        '2026-11-30',
      );
      assert.equal(response.data['added'], 1);
      assert.deepEqual(await entries(), ['2026-11-10 Home loan 12000']);
    },
  );
});
