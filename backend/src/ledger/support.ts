import { Router } from 'express';
import type { Pool } from 'pg';
import { z } from 'zod/v4';

import { won } from '../money.js';

// #430 Government support received: the income category "Government support" (migration 063) and its yearly total.
// Totals are summed in SQL (whole won, bigint), never with JavaScript floats. A support payment is an ordinary income
// entry in that category; the category is found by its stored name, so a renamed category is not counted (the answer
// says `categoryFound: false`).

/** The stored name of the default category (the screen shows "Government support"). */
export const supportCategoryName = '정부지원금';

export const summaryQuery = z.object(
  {
    year: z
      .string()
      .regex(/^20\d{2}$/, 'The year is not valid')
      .optional(),
  },
  { error: 'The query is not valid' },
);

type Row = { month: number | null; total: string };

/** The support total of a year and of each of its months (month 1 to 12, zero where nothing arrived). */
export async function supportSummary(db: Pick<Pool, 'query'>, year: number) {
  const [{ rows }, category] = await Promise.all([
    db.query<Row>(
      `SELECT extract(month FROM e.entry_date)::int AS month, coalesce(sum(e.amount), 0)::text AS total
       FROM ledger_entries e
       JOIN ledger_categories c ON c.id = e.category_id AND c.kind = 'income'
       WHERE c.name = $1 AND e.kind = 'income'
         AND e.entry_date >= make_date($2, 1, 1) AND e.entry_date < make_date($2 + 1, 1, 1)
       GROUP BY GROUPING SETS ((extract(month FROM e.entry_date)::int), ())`,
      [supportCategoryName, year],
    ),
    db.query('SELECT 1 FROM ledger_categories WHERE kind = $1 AND name = $2', [
      'income',
      supportCategoryName,
    ]),
  ]);
  const months = Array.from({ length: 12 }, (_, index) => ({ month: index + 1, total: 0 }));
  let total = 0;
  for (const row of rows) {
    if (row.month === null) total = won(row.total);
    else months[row.month - 1].total = won(row.total);
  }
  return { year, categoryFound: category.rowCount === 1, total, months };
}

export function supportRouter(pool: Pool, { today }: { today: () => string }) {
  const router = Router();

  router.get('/summary', async (req, res) => {
    const query = summaryQuery.parse(req.query);
    res.json(
      await supportSummary(pool, query.year ? Number(query.year) : Number(today().slice(0, 4))),
    );
  });

  return router;
}
