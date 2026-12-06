import assert from 'node:assert/strict';
import { test } from 'node:test';

import { Pool } from 'pg';

import { supportCategoryName } from '../src/ledger/support.js';
import { withApi } from './helpers.js';
import { must } from './must.js';
import { testDatabase } from './test-database.js';

const url = await testDatabase();

// #431 Marking an income deposit as support moves it into the category, keeps the old one for undo, and lists programs.

test(
  'marking a deposit as support moves it, lists the program and can be undone',
  { skip: !url },
  async (t) => {
    const pool = new Pool({ connectionString: url });
    t.after(() => pool.end());
    await pool.query('TRUNCATE ledger_entries RESTART IDENTITY CASCADE');
    const id = async (kind: string, name: string) =>
      must(
        (
          await pool.query<{ id: number }>(
            'SELECT id FROM ledger_categories WHERE kind = $1 AND name = $2',
            [kind, name],
          )
        ).rows[0],
      ).id;
    const salary = await id('income', '급여');
    const food = await id('expense', '식비');
    const add = async (kind: string, date: string, amount: number, categoryId: number | null) =>
      must(
        (
          await pool.query<{ id: number }>(
            `INSERT INTO ledger_entries (entry_date, kind, amount, category_id, memo)
           VALUES ($1, $2, $3, $4, 'm') RETURNING id`,
            [date, kind, amount, categoryId],
          )
        ).rows[0],
      ).id;
    const deposit = await add('income', '2026-05-10', 400_000, salary);
    const plain = await add('income', '2026-05-11', 50_000, null);
    const spending = await add('expense', '2026-05-12', 9_000, food);
    const categoryOf = async (entry: number) =>
      must(
        (
          await pool.query<{ category_id: number | null }>(
            'SELECT category_id FROM ledger_entries WHERE id = $1',
            [entry],
          )
        ).rows[0],
      ).category_id;

    await withApi(pool, async (api) => {
      const list = await api('/api/ledger/support/deposits');
      assert.deepEqual(
        (list.data as { deposits: { id: number }[] }).deposits.map((row) => row.id),
        [plain, deposit],
      );

      const put = (entry: number, program: unknown) =>
        api(`/api/ledger/support/marks/${entry}`, { method: 'PUT', body: { program } });
      assert.equal((await put(deposit, '')).status, 400);
      assert.equal((await put(spending, 'Child allowance')).status, 409);
      assert.equal((await put(99_999, 'Child allowance')).status, 404);

      assert.equal((await put(deposit, ' Child allowance ')).status, 200);
      assert.equal((await put(plain, 'Energy voucher')).status, 200);
      const support = await id('income', supportCategoryName);
      assert.equal(await categoryOf(deposit), support);

      const summary = (await api('/api/ledger/support/summary?year=2026')).data as {
        total: number;
        programs: { program: string; total: number; count: number }[];
        marked: { entryId: number; program: string }[];
      };
      assert.equal(summary.total, 450_000);
      assert.deepEqual(summary.programs, [
        { program: 'Child allowance', total: 400_000, count: 1 },
        { program: 'Energy voucher', total: 50_000, count: 1 },
      ]);
      assert.equal(summary.marked.length, 2);

      // Marked deposits leave the pick list; marking again only renames the program.
      const after = await api('/api/ledger/support/deposits');
      assert.deepEqual((after.data as { deposits: unknown[] }).deposits, []);
      await put(deposit, 'Basic pension');
      const renamed = (await api('/api/ledger/support/summary?year=2026')).data as {
        programs: { program: string }[];
      };
      assert.deepEqual(renamed.programs.map((row) => row.program).sort(), [
        'Basic pension',
        'Energy voucher',
      ]);

      // Undo restores the category from before (the first had one, the second had none).
      const undone = await api(`/api/ledger/support/marks/${deposit}`, { method: 'DELETE' });
      assert.equal(undone.status, 204);
      assert.equal(await categoryOf(deposit), salary);
      await api(`/api/ledger/support/marks/${plain}`, { method: 'DELETE' });
      assert.equal(await categoryOf(plain), null);
      const again = await api(`/api/ledger/support/marks/${plain}`, { method: 'DELETE' });
      assert.equal(again.status, 404);

      // Deleting a marked entry removes its mark.
      await put(deposit, 'Basic pension');
      await pool.query('DELETE FROM ledger_entries WHERE id = $1', [deposit]);
      const marks = await pool.query('SELECT 1 FROM ledger_support_marks');
      assert.equal(marks.rowCount, 0);
    });
  },
);
