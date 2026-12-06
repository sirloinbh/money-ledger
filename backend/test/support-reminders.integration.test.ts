import assert from 'node:assert/strict';
import { test } from 'node:test';

import { Pool } from 'pg';

import { supportCategoryName } from '../src/ledger/support.js';
import { reminderState } from '../src/ledger/support-reminders.js';
import { withApi } from './helpers.js';
import { must } from './must.js';
import { testDatabase } from './test-database.js';

const url = await testDatabase();

// #432 Expected support payments entered by hand: paid, due, missed and upcoming from the marked deposits.

test('a reminder is paid, missed, due, upcoming or inactive by the service date', () => {
  const state = (month: number, year: number, paid = false, active = true) =>
    reminderState(active, paid, month, year, '2026-11-30');
  assert.equal(state(3, 2026), 'missed');
  assert.equal(state(11, 2026), 'due');
  assert.equal(state(12, 2026), 'upcoming');
  assert.equal(state(3, 2025), 'missed');
  assert.equal(state(1, 2027), 'upcoming');
  assert.equal(state(3, 2026, true), 'paid');
  assert.equal(state(3, 2026, true, false), 'inactive');
});

test(
  'reminders are added, changed, deleted and follow the marked deposits',
  { skip: !url },
  async (t) => {
    const pool = new Pool({ connectionString: url });
    t.after(() => pool.end());
    await pool.query('TRUNCATE ledger_entries, ledger_support_reminders RESTART IDENTITY CASCADE');
    const category = must(
      (
        await pool.query<{ id: number }>(
          'SELECT id FROM ledger_categories WHERE kind = $1 AND name = $2',
          ['income', supportCategoryName],
        )
      ).rows[0],
    ).id;
    const deposit = async (date: string, amount: number) =>
      must(
        (
          await pool.query<{ id: number }>(
            `INSERT INTO ledger_entries (entry_date, kind, amount, category_id) VALUES ($1, 'income', $2, $3)
         RETURNING id`,
            [date, amount, category],
          )
        ).rows[0],
      ).id;

    await withApi(
      pool,
      async (api) => {
        type Reminder = { id: number; name: string; state: string; paidAmount: number | null };
        const list = async (year = 2026) =>
          (await api(`/api/ledger/support/reminders?year=${year}`)).data as {
            reminders: Reminder[];
          };
        const create = (body: unknown) =>
          api('/api/ledger/support/reminders', { method: 'POST', body });

        assert.equal((await create({ name: '', month: 3 })).status, 400);
        assert.equal((await create({ name: 'Basic pension', month: 13 })).status, 400);
        assert.equal((await create({ name: 'Basic pension', month: 3, amount: -1 })).status, 400);

        const pension = await create({ name: 'Basic pension', month: 3, amount: 400_000 });
        assert.equal(pension.status, 201);
        const voucher = await create({ name: 'Energy voucher', month: 11 });
        const later = await create({ name: 'Winter aid', month: 12 });
        const off = await create({ name: 'Old aid', month: 2, active: false });
        const pensionId = (pension.data as { id: number }).id;

        const first = (await list()).reminders;
        assert.deepEqual(
          first.map((row) => [row.name, row.state]),
          [
            ['Old aid', 'inactive'],
            ['Basic pension', 'missed'],
            ['Energy voucher', 'due'],
            ['Winter aid', 'upcoming'],
          ],
        );
        assert.ok(voucher.status === 201 && later.status === 201 && off.status === 201);

        // A deposit marked with the same program name (any letter case) makes the reminder paid for its year.
        const entry = await deposit('2026-03-10', 400_000);
        const marked = await api(`/api/ledger/support/marks/${entry}`, {
          method: 'PUT',
          body: { program: 'basic PENSION' },
        });
        assert.equal(marked.status, 200);
        const paid = (await list()).reminders.find((row) => row.id === pensionId);
        assert.deepEqual([paid?.state, paid?.paidAmount], ['paid', 400_000]);
        // Another year has no payment.
        assert.equal(
          (await list(2027)).reminders.find((row) => row.id === pensionId)?.state,
          'upcoming',
        );
        assert.equal(
          (await list(2025)).reminders.find((row) => row.id === pensionId)?.state,
          'missed',
        );

        // Change and delete.
        const changed = await api(`/api/ledger/support/reminders/${pensionId}`, {
          method: 'PUT',
          body: { name: 'Basic pension', month: 4, amount: null, note: 'Paid on the 25th' },
        });
        assert.equal(changed.status, 200);
        assert.equal(
          (
            await api('/api/ledger/support/reminders/99999', {
              method: 'PUT',
              body: { name: 'x', month: 1 },
            })
          ).status,
          404,
        );
        assert.equal(
          (await api(`/api/ledger/support/reminders/${pensionId}`, { method: 'DELETE' })).status,
          204,
        );
        assert.equal(
          (await api(`/api/ledger/support/reminders/${pensionId}`, { method: 'DELETE' })).status,
          404,
        );
      },
      { today: () => '2026-11-30' },
    );
  },
);
