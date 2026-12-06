import assert from 'node:assert/strict';
import { test } from 'node:test';

import { Pool } from 'pg';

import { supportCategoryName } from '../src/ledger/support.js';
import { withApi } from './helpers.js';
import { must } from './must.js';
import { testDatabase } from './test-database.js';

const url = await testDatabase();

// #430 Government support: the default category and the yearly and monthly totals of its income entries.

test(
  'the yearly and monthly support totals count only that category and year',
  { skip: !url },
  async (t) => {
    const pool = new Pool({ connectionString: url });
    t.after(() => pool.end());
    await pool.query('TRUNCATE ledger_entries RESTART IDENTITY CASCADE');

    const category = async (kind: string, name: string) =>
      (
        await pool.query<{ id: number }>(
          'SELECT id FROM ledger_categories WHERE kind = $1 AND name = $2',
          [kind, name],
        )
      ).rows[0]?.id;
    const support = await category('income', supportCategoryName);
    assert.ok(support, 'migration 063 seeds the Government support category');
    const salary = await category('income', '급여');
    const add = (date: string, kind: string, amount: number, categoryId: number | undefined) =>
      pool.query(
        'INSERT INTO ledger_entries (entry_date, kind, amount, category_id) VALUES ($1, $2, $3, $4)',
        [date, kind, amount, categoryId],
      );
    await add('2026-03-10', 'income', 600_000, support);
    await add('2026-03-28', 'income', 100_000, support);
    await add('2026-12-31', 'income', 50_000, support);
    await add('2025-12-31', 'income', 999_999, support); // another year
    await add('2026-03-12', 'income', 3_000_000, salary); // another category

    await withApi(pool, async (api) => {
      const answer = await api('/api/ledger/support/summary?year=2026');
      assert.equal(answer.status, 200);
      const data = answer.data as {
        year: number;
        categoryFound: boolean;
        total: number;
        months: { month: number; total: number }[];
      };
      assert.equal(data.year, 2026);
      assert.equal(data.categoryFound, true);
      assert.equal(data.total, 750_000);
      assert.equal(data.months.length, 12);
      assert.equal(must(data.months[2]).total, 700_000);
      assert.equal(must(data.months[11]).total, 50_000);
      assert.equal(must(data.months[0]).total, 0);

      const none = await api('/api/ledger/support/summary?year=2024');
      assert.equal((none.data as { total: number }).total, 0);

      const bad = await api('/api/ledger/support/summary?year=abc');
      assert.equal(bad.status, 400);

      // A renamed category is no longer found: nothing is counted and the answer says so.
      await pool.query('UPDATE ledger_categories SET name = $1 WHERE id = $2', [
        'Renamed',
        support,
      ]);
      const renamed = await api('/api/ledger/support/summary?year=2026');
      assert.equal((renamed.data as { categoryFound: boolean }).categoryFound, false);
      assert.equal((renamed.data as { total: number }).total, 0);
      await pool.query('UPDATE ledger_categories SET name = $1 WHERE id = $2', [
        supportCategoryName,
        support,
      ]);
    });
  },
);
