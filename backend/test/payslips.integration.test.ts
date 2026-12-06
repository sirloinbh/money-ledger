import assert from 'node:assert/strict';
import { test } from 'node:test';

import { Pool } from 'pg';

import { expectedNet, totals } from '../src/ledger/payslips.js';
import { withApi } from './helpers.js';
import { testDatabase } from './test-database.js';

const url = await testDatabase();

// #391 Payslips: lines that add up, one salary entry per pay month, year-to-date totals, card deduction prefill.

test('expectedNet is gross pay plus bonuses minus deductions', () => {
  assert.equal(
    expectedNet({
      grossPay: 3_000_000,
      lines: [
        { kind: 'deduction', code: 'income_tax', amount: 100_000 },
        { kind: 'bonus', code: 'other', name: 'Meal', amount: 200_000 },
      ],
    }),
    3_100_000,
  );
});

test('totals split tax, insurance and other deductions', () => {
  const result = totals([
    {
      id: 1,
      payMonth: '2026-01',
      payDate: '2026-01-25',
      grossPay: 3_000_000,
      totalPay: 3_200_000,
      netPay: 2_700_000,
      entryId: 1,
      lines: [
        { id: 1, kind: 'deduction', code: 'income_tax', name: null, amount: 100_000 },
        { id: 2, kind: 'deduction', code: 'local_income_tax', name: null, amount: 10_000 },
        { id: 3, kind: 'deduction', code: 'national_pension', name: null, amount: 135_000 },
        { id: 4, kind: 'deduction', code: 'other', name: 'Union', amount: 5_000 },
        { id: 5, kind: 'bonus', code: 'other', name: 'Meal', amount: 200_000 },
      ],
    },
  ]);
  assert.deepEqual(result, {
    count: 1,
    totalPay: 3_200_000,
    tax: 110_000,
    insurance: 135_000,
    deductions: 250_000,
    netPay: 2_700_000,
  });
});

const deductions = [
  { kind: 'deduction', code: 'income_tax', amount: 100_000 },
  { kind: 'deduction', code: 'local_income_tax', amount: 10_000 },
  { kind: 'deduction', code: 'national_pension', amount: 135_000 },
  { kind: 'deduction', code: 'health_insurance', amount: 104_000 },
];
const body = (payMonth: string, extra: Record<string, unknown> = {}) => ({
  payMonth,
  grossPay: 3_000_000,
  netPay: 2_651_000,
  lines: deductions,
  ...extra,
});

type Payslip = { id: number; entryId: number; totalPay: number; netPay: number };

test(
  'saving a payslip posts one salary entry and editing updates it',
  { skip: !url },
  async (t) => {
    const pool = new Pool({ connectionString: url });
    t.after(() => pool.end());
    await pool.query(
      'TRUNCATE ledger_entries, ledger_payslips, ledger_tax_salaries RESTART IDENTITY CASCADE',
    );

    await withApi(pool, async (api) => {
      const created = await api('/api/ledger/payslips', {
        method: 'POST',
        body: body('2026-03', { payDate: '2026-03-25' }),
      });
      assert.equal(created.status, 201);
      const first = created.data['payslip'] as Payslip;
      assert.equal(first.netPay, 2_651_000);

      const entries = await pool.query(
        `SELECT e.id, e.kind, e.amount::text, to_char(e.entry_date, 'YYYY-MM-DD') AS date, c.name AS category
       FROM ledger_entries e LEFT JOIN ledger_categories c ON c.id = e.category_id`,
      );
      assert.equal(entries.rowCount, 1);
      assert.equal(entries.rows[0].kind, 'income');
      assert.equal(entries.rows[0].amount, '2651000');
      assert.equal(entries.rows[0].date, '2026-03-25');
      assert.equal(entries.rows[0].id, first.entryId);
      assert.equal(entries.rows[0].category, '급여');

      // One payslip per pay month.
      const again = await api('/api/ledger/payslips', { method: 'POST', body: body('2026-03') });
      assert.equal(again.status, 409);

      // Lines that do not add up are refused and nothing is saved.
      const wrong = await api('/api/ledger/payslips', {
        method: 'POST',
        body: body('2026-04', { netPay: 2_000_000 }),
      });
      assert.equal(wrong.status, 422);
      assert.match(String(wrong.data['error']), /do not add up/);
      // A bonus needs a name, a standard name cannot be a bonus, a month must be valid.
      for (const bad of [
        { lines: [{ kind: 'bonus', code: 'other', amount: 1 }] },
        { lines: [{ kind: 'bonus', code: 'income_tax', amount: 1 }] },
        { payMonth: '2026-13' },
        { netPay: 1.5 },
      ]) {
        const refused = await api('/api/ledger/payslips', {
          method: 'POST',
          body: body('2026-04', bad),
        });
        assert.equal(refused.status, 400, JSON.stringify(bad));
      }

      // Editing keeps the same entry and updates it: add a bonus, so the net pay rises.
      const edited = await api(`/api/ledger/payslips/${first.id}`, {
        method: 'PUT',
        body: body('2026-03', {
          payDate: '2026-03-26',
          netPay: 2_851_000,
          lines: [...deductions, { kind: 'bonus', code: 'other', name: 'Meal', amount: 200_000 }],
        }),
      });
      assert.equal(edited.status, 200);
      const after = edited.data['payslip'] as Payslip;
      assert.equal(after.entryId, first.entryId);
      assert.equal(after.totalPay, 3_200_000);
      const entry = await pool.query(
        "SELECT amount::text, to_char(entry_date, 'YYYY-MM-DD') AS date FROM ledger_entries",
      );
      assert.equal(entry.rowCount, 1);
      assert.deepEqual(entry.rows[0], { amount: '2851000', date: '2026-03-26' });

      // An entry the user deleted by hand is posted again on the next edit.
      await pool.query('DELETE FROM ledger_entries');
      const repost = await api(`/api/ledger/payslips/${first.id}`, {
        method: 'PUT',
        body: body('2026-03', {
          netPay: 2_851_000,
          lines: [...deductions, { kind: 'bonus', code: 'other', name: 'Meal', amount: 200_000 }],
        }),
      });
      assert.equal(repost.status, 200);
      assert.equal((await pool.query('SELECT 1 FROM ledger_entries')).rowCount, 1);

      // A second month; the year-to-date totals add both.
      await api('/api/ledger/payslips', { method: 'POST', body: body('2026-04') });
      await api('/api/ledger/payslips', { method: 'POST', body: body('2025-12') }); // another year
      const list = await api('/api/ledger/payslips?year=2026');
      assert.deepEqual(list.data['yearToDate'], {
        count: 2,
        totalPay: 3_200_000 + 3_000_000,
        tax: 220_000,
        insurance: 478_000,
        deductions: 349_000 * 2,
        netPay: 2_851_000 + 2_651_000,
      });

      // The card deduction estimate offers the year-to-date pay as the total salary.
      const card = await api('/api/ledger/tax/card-deduction?year=2026');
      assert.equal(card.data['payslipTotal'], 6_200_000);
      const none = await api('/api/ledger/tax/card-deduction?year=2024');
      assert.equal(none.data['payslipTotal'], null);

      // Deleting a payslip deletes its salary entry; an unknown one is 404.
      const removed = await api(`/api/ledger/payslips/${first.id}`, { method: 'DELETE' });
      assert.equal(removed.status, 204);
      assert.equal((await pool.query('SELECT 1 FROM ledger_entries')).rowCount, 2);
      assert.equal(
        (await api(`/api/ledger/payslips/${first.id}`, { method: 'DELETE' })).status,
        404,
      );
    });
  },
);
