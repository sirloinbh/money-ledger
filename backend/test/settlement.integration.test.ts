import assert from 'node:assert/strict';
import { test } from 'node:test';

import { Pool } from 'pg';

import { resultOf } from '../src/ledger/settlement.js';
import { withApi } from './helpers.js';
import { must } from './must.js';
import { testDatabase } from './test-database.js';

const url = await testDatabase();

// #392 The year-end settlement: one entry in the payment month, edits update it, compared with the payslips.

test('the result is the withheld tax minus the determined tax', () => {
  assert.equal(resultOf(1_200_000, 900_000), 300_000);
  assert.equal(resultOf(800_000, 900_000), -100_000);
  assert.equal(resultOf(5, 5), 0);
});

const record = (extra: Record<string, unknown> = {}) => ({
  year: 2026,
  totalSalary: 40_000_000,
  determinedTax: 900_000,
  withheldTax: 1_200_000,
  payMonth: '2027-02',
  ...extra,
});

type Entry = { id: number; kind: string; amount: string; date: string; category: string | null };
const entries = async (pool: Pool) =>
  (
    await pool.query<Entry>(
      `SELECT e.id, e.kind, e.amount::text, to_char(e.entry_date, 'YYYY-MM-DD') AS date, c.name AS category
       FROM ledger_entries e LEFT JOIN ledger_categories c ON c.id = e.category_id ORDER BY e.id`,
    )
  ).rows;

test('saving a settlement posts one entry in the payment month', { skip: !url }, async (t) => {
  const pool = new Pool({ connectionString: url });
  t.after(() => pool.end());
  await pool.query(
    'TRUNCATE ledger_entries, ledger_payslips, ledger_tax_settlements, ledger_tax_salaries RESTART IDENTITY CASCADE',
  );

  await withApi(pool, async (api) => {
    // Nothing saved yet.
    const empty = await api('/api/ledger/settlements?year=2026');
    assert.equal(empty.data['settlement'], null);

    // Payslips of the year to compare with: tax 1,100,000 withheld, total pay 39,000,000.
    for (let month = 1; month <= 12; month += 1) {
      const payMonth = `2026-${String(month).padStart(2, '0')}`;
      const response = await api('/api/ledger/payslips', {
        method: 'POST',
        body: {
          payMonth,
          grossPay: 3_250_000,
          netPay: 3_250_000 - 91_666,
          lines: [{ kind: 'deduction', code: 'income_tax', amount: 91_666 }],
        },
      });
      assert.equal(response.status, 201);
    }
    await pool.query('DELETE FROM ledger_entries');
    await pool.query('UPDATE ledger_payslips SET entry_id = NULL');

    // A refund: income in the payment month, category Tax refund.
    const saved = await api('/api/ledger/settlements', {
      method: 'PUT',
      body: record({ note: 'Medical' }),
    });
    assert.equal(saved.status, 200);
    const settlement = saved.data['settlement'] as { result: number; kind: string; note: string };
    assert.equal(settlement.result, 300_000);
    assert.equal(settlement.kind, 'refund');
    assert.equal(settlement.note, 'Medical');
    const first = await entries(pool);
    assert.equal(first.length, 1);
    assert.deepEqual(
      { ...first[0], id: 0 },
      { id: 0, kind: 'income', amount: '300000', date: '2027-02-25', category: '세금 환급' },
    );

    // The record is compared with the payslips: salary 40,000,000 vs 39,000,000; tax 1,200,000 vs 1,099,992.
    assert.deepEqual(saved.data['comparison'], {
      payslips: { count: 12, totalPay: 39_000_000, withheldTax: 1_099_992 },
      salaryDifference: 1_000_000,
      withheldTaxDifference: 100_008,
      cardDeduction: null,
    });

    // Saving again edits the same entry (amount and date).
    await api('/api/ledger/settlements', {
      method: 'PUT',
      body: record({ withheldTax: 1_000_000, payDate: '2027-03-10', payMonth: '2027-03' }),
    });
    const second = await entries(pool);
    assert.equal(second.length, 1);
    assert.equal(must(second[0]).id, must(first[0]).id);
    assert.equal(must(second[0]).amount, '100000');
    assert.equal(must(second[0]).date, '2027-03-10');

    // Extra tax: the same entry becomes an expense in the Tax paid category.
    await api('/api/ledger/settlements', { method: 'PUT', body: record({ withheldTax: 800_000 }) });
    const third = await entries(pool);
    assert.equal(third.length, 1);
    assert.equal(must(third[0]).id, must(first[0]).id);
    assert.equal(must(third[0]).kind, 'expense');
    assert.equal(must(third[0]).amount, '100000');
    assert.equal(must(third[0]).category, '납부 세금');

    // Nothing to refund or pay: no entry.
    await api('/api/ledger/settlements', { method: 'PUT', body: record({ withheldTax: 900_000 }) });
    assert.equal((await entries(pool)).length, 0);

    // The entry comes back when the result is not zero again; the record stays one row.
    await api('/api/ledger/settlements', { method: 'PUT', body: record() });
    assert.equal((await entries(pool)).length, 1);
    assert.equal((await pool.query('SELECT 1 FROM ledger_tax_settlements')).rowCount, 1);

    // Bad input.
    for (const bad of [
      { payMonth: '2025-12' },
      { payMonth: '2030-01' },
      { determinedTax: -1 },
      { withheldTax: 1.5 },
      { year: 1999 },
    ]) {
      assert.equal(
        (await api('/api/ledger/settlements', { method: 'PUT', body: record(bad) })).status,
        400,
        JSON.stringify(bad),
      );
    }

    // Deleting the record deletes its entry; a missing year is 404.
    assert.equal((await api('/api/ledger/settlements/2026', { method: 'DELETE' })).status, 204);
    assert.equal((await entries(pool)).length, 0);
    assert.equal((await api('/api/ledger/settlements/2026', { method: 'DELETE' })).status, 404);
    assert.equal((await api('/api/ledger/settlements/20x', { method: 'DELETE' })).status, 400);
  });
});
