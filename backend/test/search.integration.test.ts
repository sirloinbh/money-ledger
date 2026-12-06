import assert from 'node:assert/strict';
import { test } from 'node:test';

import { Pool } from 'pg';

import { resetDatabase, withApi } from './helpers.js';
import { testDatabase } from './test-database.js';

// #403 The search against the real tables. Skipped (not passed) without TEST_DATABASE_URL.
const url = await testDatabase();

type Result = { title: string; href: string; kind: string; snippet: string };

test(
  'a word from a saved entry, asset and goal finds it; % matches literally',
  { skip: !url },
  async (t) => {
    const pool = new Pool({ connectionString: url });
    t.after(() => pool.end());
    await resetDatabase(pool);
    const { rows } = await pool.query<{ id: number }>(
      "SELECT id FROM ledger_categories WHERE kind = 'expense' ORDER BY id LIMIT 1",
    );
    const categoryId = Number(rows[0]!.id);
    await pool.query(
      "INSERT INTO ledger_entries (entry_date, kind, amount, category_id, merchant, memo) VALUES ('2026-11-10', 'expense', 4500, $1, 'Zebra Cafe', 'morning coffee')",
      [categoryId],
    );
    await pool.query(
      "INSERT INTO portfolio_assets (name, asset_type, value_krw, memo) VALUES ('Zebra savings', 'cash', 1000000, '')",
    );
    await pool.query(
      "INSERT INTO savings_goals (name, target_amount, source, start_month) VALUES ('Zebra trip', 3000000, 'surplus', '2026-11-01')",
    );
    await withApi(pool, async (call) => {
      const found = (await call('/api/search?q=ZEBRA')).data['results'] as Result[];
      assert.deepEqual(found.map((r) => r.href).sort(), [
        '/goals',
        '/ledger?from=2026-11-10&to=2026-11-10',
        '/portfolio',
      ]);
      const entry = found.find((r) => r.href.startsWith('/ledger'))!;
      assert.equal(entry.title, 'Zebra Cafe');
      assert.equal(entry.snippet, '2026-11-10 · Expense · ₩4,500');
      const both = (await call('/api/search?q=zebra%20coffee')).data['results'] as Result[];
      assert.deepEqual(
        both.map((r) => r.title),
        ['Zebra Cafe'],
      );
      assert.deepEqual((await call('/api/search?q=%25')).data['results'], []);
    });
  },
);
