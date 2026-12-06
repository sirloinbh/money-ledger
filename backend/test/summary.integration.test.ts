import assert from 'node:assert/strict';
import { test } from 'node:test';

import { Pool } from 'pg';

import { runMigration, withApi } from './helpers.js';
import { must } from './must.js';
import { testDatabase } from './test-database.js';

// #184 This file's own copy of the test DB (undefined without TEST_DATABASE_URL: the DB tests are skipped).
const url = await testDatabase();

type Summary = {
  month: string;
  income: number;
  expense: number;
  balance: number;
  previous: { income: number; expense: number; balance: number };
  flow: {
    income: number;
    fixedCosts: number;
    loans: number;
    savings: number;
    otherSpending: number;
    leftOver: number;
  };
  categories: {
    categoryId: number | null;
    name: string;
    hidden: boolean;
    amount: number;
    share: string;
  }[];
};

// Requires a dedicated test DB with database/migrations applied. Skipped (not passed) without it.
test('monthly summary against the real database', { skip: !url }, async (t) => {
  const pool = new Pool({ connectionString: url });
  t.after(() => pool.end());

  const reset = async () => {
    await pool.query('TRUNCATE ledger_categories RESTART IDENTITY CASCADE');
    await runMigration(pool, '002_ledger_categories.sql');
  };
  const categoryIds = async () => {
    const { rows } = await pool.query<{ id: string; kind: string; name: string }>(
      'SELECT id, kind, name FROM ledger_categories',
    );
    return Object.fromEntries(rows.map((row) => [`${row.kind}/${row.name}`, Number(row.id)]));
  };
  const add = (date: string, kind: string, amount: number, categoryId: number | null) =>
    pool.query(
      'INSERT INTO ledger_entries (entry_date, kind, amount, category_id) VALUES ($1, $2, $3, $4)',
      [date, kind, amount, categoryId],
    );
  const summary = async (month: string) => {
    let result: Summary | undefined;
    await withApi(pool, async (call) => {
      const response = await call(`/api/ledger/summary?month=${month}`);
      assert.equal(response.status, 200, JSON.stringify(response.data));
      result = response.data as unknown as Summary;
    });
    return result!;
  };

  await t.test('the totals equal the sums of the same month entries, ends included', async () => {
    await reset();
    const ids = await categoryIds();
    await add('2026-10-31', 'expense', 99999, must(ids['expense/식비'])); // the month before
    await add('2026-11-01', 'expense', 30000, must(ids['expense/식비']));
    await add('2026-11-15', 'expense', 12000, must(ids['expense/식비']));
    await add('2026-11-20', 'expense', 50000, must(ids['expense/교통']));
    await add('2026-11-30', 'expense', 8000, null); // Uncategorized, last day
    await add('2026-11-10', 'income', 3000000, must(ids['income/급여']));
    await add('2026-11-25', 'income', 50000, null);
    await add('2026-12-01', 'income', 77777, must(ids['income/급여'])); // the month after
    // A hidden category still counts its spending.
    await pool.query('UPDATE ledger_categories SET hidden = true WHERE id = $1', [
      ids['expense/교통'],
    ]);

    const result = await summary('2026-11');
    // The same numbers straight from the entries of November.
    const { rows } = await pool.query<{ kind: string; total: string }>(
      `SELECT kind, sum(amount)::text AS total FROM ledger_entries
       WHERE entry_date BETWEEN '2026-11-01' AND '2026-11-30' GROUP BY kind`,
    );
    const direct = Object.fromEntries(rows.map((row) => [row.kind, Number(row.total)]));
    assert.deepEqual(
      { income: result.income, expense: result.expense, balance: result.balance },
      {
        income: direct['income'],
        expense: direct['expense'],
        balance: must(direct['income']) - must(direct['expense']),
      },
    );
    assert.deepEqual(
      { income: result.income, expense: result.expense, balance: result.balance },
      { income: 3050000, expense: 100000, balance: 2950000 },
    );
    // Largest first; the shares are of the month's expense, rounded half away from zero to one decimal.
    assert.deepEqual(result.categories, [
      { categoryId: ids['expense/교통'], name: '교통', hidden: true, amount: 50000, share: '50.0' },
      {
        categoryId: ids['expense/식비'],
        name: '식비',
        hidden: false,
        amount: 42000,
        share: '42.0',
      },
      { categoryId: null, name: 'Uncategorized', hidden: false, amount: 8000, share: '8.0' },
    ]);
    assert.equal(
      result.categories.reduce((sum, category) => sum + category.amount, 0),
      result.expense,
    );
  });

  await t.test('shares round in SQL, and a month without expense has none', async () => {
    await reset();
    const ids = await categoryIds();
    // 1 / 3 and 2 / 3 of the expense: 33.3 and 66.7.
    await add('2026-02-01', 'expense', 1, must(ids['expense/식비']));
    await add('2026-02-28', 'expense', 2, must(ids['expense/교통']));
    const february = await summary('2026-02');
    assert.deepEqual(
      february.categories.map((category) => category.share),
      ['66.7', '33.3'],
    );

    // Only zero-won expenses: no division by zero, every share 0.0.
    await add('2026-03-05', 'expense', 0, must(ids['expense/식비']));
    const march = await summary('2026-03');
    assert.equal(march.expense, 0);
    assert.deepEqual(
      march.categories.map((category) => category.share),
      ['0.0'],
    );

    const empty = await summary('2026-04');
    assert.deepEqual(empty, {
      month: '2026-04',
      income: 0,
      expense: 0,
      balance: 0,
      flow: { income: 0, fixedCosts: 0, loans: 0, savings: 0, otherSpending: 0, leftOver: 0 },
      previous: { income: 0, expense: 0, balance: 0 },
      categories: [],
    });
  });

  await t.test('a month with more spending than income has a negative balance', async () => {
    await reset();
    const ids = await categoryIds();
    await add('2026-05-10', 'income', 1000, must(ids['income/급여']));
    await add('2026-05-11', 'expense', 2500, must(ids['expense/식비']));
    const may = await summary('2026-05');
    assert.equal(may.balance, -1500);
  });

  await t.test(
    'the flow splits the month into fixed costs, loan interest, savings and the rest (#457)',
    async () => {
      await reset();
      const ids = await categoryIds();
      const food = must(ids['expense/식비']);
      const entry = async (date: string, kind: string, amount: number) =>
        Number(
          must(
            (
              await pool.query<{ id: string }>(
                'INSERT INTO ledger_entries (entry_date, kind, amount, category_id) VALUES ($1, $2, $3, $4) RETURNING id',
                [date, kind, amount, kind === 'transfer' ? null : food],
              )
            ).rows[0],
          ).id,
        );
      await add('2026-06-01', 'income', 3000000, must(ids['income/급여']));
      const rent = await entry('2026-06-02', 'expense', 500000);
      const interest = await entry('2026-06-03', 'expense', 40000);
      await entry('2026-06-04', 'transfer', 300000);
      await entry('2026-06-05', 'expense', 160000);
      // A fixed cost run of the month before must not count.
      const lastMonth = await entry('2026-05-02', 'expense', 500000);
      const fixed = await pool.query<{ id: string }>(
        `INSERT INTO ledger_fixed_costs (name, category_id, amount, day_of_month, start_month)
       VALUES ('Rent', $1, 500000, 2, '2026-05-01') RETURNING id`,
        [food],
      );
      const fixedId = must(fixed.rows[0]).id;
      await pool.query(
        `INSERT INTO ledger_fixed_cost_runs (fixed_cost_id, month, entry_id, confirmed) VALUES
         ($1, '2026-06-01', $2, true), ($1, '2026-05-01', $3, true)`,
        [fixedId, rent, lastMonth],
      );
      const loan = await pool.query<{ id: string }>(
        `INSERT INTO ledger_loans (name, principal, annual_rate, repayment, term_months, payment_day, start_month, category_id)
       VALUES ('Loan', 10000000, 4.8, 'interest_only', 12, 3, '2026-06-01', $1) RETURNING id`,
        [food],
      );
      await pool.query(
        `INSERT INTO ledger_loan_runs (loan_id, month, interest, principal_paid, balance_after, entry_id)
       VALUES ($1, '2026-06-01', 40000, 0, 10000000, $2)`,
        [must(loan.rows[0]).id, interest],
      );

      const june = await summary('2026-06');
      // May has one entry, the rent run of that month (an expense of 500000 and no income).
      assert.deepEqual(june.previous, { income: 0, expense: 500000, balance: -500000 });
      assert.deepEqual(june.flow, {
        income: 3000000,
        fixedCosts: 500000,
        loans: 40000,
        savings: 300000,
        otherSpending: 160000,
        leftOver: 2000000,
      });
      // The steps add up: income minus every step is what is left, and savings are not spending.
      const { income, fixedCosts, loans, savings, otherSpending, leftOver } = june.flow;
      assert.equal(income - fixedCosts - loans - savings - otherSpending, leftOver);
      assert.equal(june.expense, fixedCosts + loans + otherSpending);
      assert.equal(june.balance - savings, leftOver);
    },
  );

  await t.test('the first and last months the API accepts are answered', async () => {
    await reset();
    assert.equal((await summary('1900-01')).expense, 0);
    assert.equal((await summary('2100-12')).expense, 0);
  });
});
