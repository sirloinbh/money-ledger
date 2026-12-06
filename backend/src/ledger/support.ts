import { Router } from 'express';
import type { Pool } from 'pg';
import { z } from 'zod/v4';

import { inTransaction } from '../db.js';
import { won } from '../money.js';
import { HttpError, parseId } from '../standard/http.js';

// #430 Government support received: the income category "Government support" (migration 063) and its yearly total.
// Totals are summed in SQL (whole won, bigint), never with JavaScript floats. A support payment is an ordinary income
// entry in that category; the category is found by its stored name, so a renamed category is not counted (the answer
// says `categoryFound: false`). #431 Marking an income deposit as support moves it into that category and keeps the
// program name and the old category (table ledger_support_marks), so undoing restores it.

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

export const markBody = z.object(
  {
    program: z
      .string({ error: 'Enter the program name' })
      .trim()
      .min(1, 'Enter the program name')
      .max(100, 'The program name must be 100 characters or fewer'),
  },
  { error: 'The request body must be a JSON object' },
);

type Row = { month: number | null; total: string };

/** The support total of a year and of each of its months (month 1 to 12, zero where nothing arrived). */
async function supportSummary(db: Pick<Pool, 'query'>, year: number) {
  const [{ rows }, category, programRows, markedRows] = await Promise.all([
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
    // The marked deposits of the year by program (a deposit moved out of the category later is not counted).
    db.query<{ program: string; total: string; count: number }>(
      `SELECT m.program, sum(e.amount)::text AS total, count(*)::int AS count
       FROM ledger_support_marks m
       JOIN ledger_entries e ON e.id = m.entry_id AND e.kind = 'income'
       JOIN ledger_categories c ON c.id = e.category_id AND c.name = $1
       WHERE e.entry_date >= make_date($2, 1, 1) AND e.entry_date < make_date($2 + 1, 1, 1)
       GROUP BY m.program ORDER BY sum(e.amount) DESC, m.program`,
      [supportCategoryName, year],
    ),
    // The marked deposits themselves, so a mark can be undone.
    db.query<{ entry_id: number; date: string; amount: string; program: string }>(
      `SELECT e.id AS entry_id, to_char(e.entry_date, 'YYYY-MM-DD') AS date, e.amount::text, m.program
       FROM ledger_support_marks m
       JOIN ledger_entries e ON e.id = m.entry_id AND e.kind = 'income'
       JOIN ledger_categories c ON c.id = e.category_id AND c.name = $1
       WHERE e.entry_date >= make_date($2, 1, 1) AND e.entry_date < make_date($2 + 1, 1, 1)
       ORDER BY e.entry_date DESC, e.id DESC`,
      [supportCategoryName, year],
    ),
  ]);
  const months = Array.from({ length: 12 }, (_, index) => ({ month: index + 1, total: 0 }));
  let total = 0;
  for (const row of rows) {
    if (row.month === null) total = won(row.total);
    else {
      const month = months[row.month - 1];
      if (month) month.total = won(row.total);
    }
  }
  const programs = programRows.rows.map((row) => ({
    program: row.program,
    total: won(row.total),
    count: row.count,
  }));
  const marked = markedRows.rows.map((row) => ({
    entryId: row.entry_id,
    date: row.date,
    amount: won(row.amount),
    program: row.program,
  }));
  return { year, categoryFound: category.rowCount === 1, total, months, programs, marked };
}

export function supportRouter(pool: Pool, { today }: { today: () => string }) {
  const router = Router();

  router.get('/summary', async (req, res) => {
    const query = summaryQuery.parse(req.query);
    res.json(
      await supportSummary(pool, query.year ? Number(query.year) : Number(today().slice(0, 4))),
    );
  });

  // The latest income deposits that are not support yet, to pick from.
  router.get('/deposits', async (_req, res) => {
    const { rows } = await pool.query<{
      id: number;
      date: string;
      amount: string;
      merchant: string | null;
      memo: string | null;
    }>(
      `SELECT e.id, to_char(e.entry_date, 'YYYY-MM-DD') AS date, e.amount::text, e.merchant, e.memo
       FROM ledger_entries e
       LEFT JOIN ledger_categories c ON c.id = e.category_id
       WHERE e.kind = 'income' AND (c.name IS DISTINCT FROM $1)
         AND NOT EXISTS (SELECT 1 FROM ledger_support_marks m WHERE m.entry_id = e.id)
       ORDER BY e.entry_date DESC, e.id DESC LIMIT 20`,
      [supportCategoryName],
    );
    res.json({
      deposits: rows.map((row) => ({
        id: row.id,
        date: row.date,
        amount: won(row.amount),
        merchant: row.merchant,
        memo: row.memo,
      })),
    });
  });

  // Mark an income deposit as support from program X (again: renames the program).
  router.put('/marks/:entryId', async (req, res) => {
    const entryId = parseId(req.params.entryId, 'entry');
    const body = markBody.parse(req.body);
    await inTransaction(pool, async (client) => {
      const entry = await client.query<{ kind: string; category_id: number | null }>(
        'SELECT kind, category_id FROM ledger_entries WHERE id = $1 FOR UPDATE',
        [entryId],
      );
      if (!entry.rows[0]) throw new HttpError(404, 'Entry not found');
      if (entry.rows[0].kind !== 'income')
        throw new HttpError(409, 'Only an income deposit can be marked as support');
      const category = await client.query<{ id: number }>(
        'SELECT id FROM ledger_categories WHERE kind = $1 AND name = $2',
        ['income', supportCategoryName],
      );
      if (!category.rows[0])
        throw new HttpError(409, 'The Government support category is missing or renamed');
      const marked = await client.query('SELECT 1 FROM ledger_support_marks WHERE entry_id = $1', [
        entryId,
      ]);
      if (marked.rowCount) {
        await client.query('UPDATE ledger_support_marks SET program = $2 WHERE entry_id = $1', [
          entryId,
          body.program,
        ]);
      } else {
        await client.query(
          'INSERT INTO ledger_support_marks (entry_id, program, previous_category_id) VALUES ($1, $2, $3)',
          [entryId, body.program, entry.rows[0].category_id],
        );
      }
      await client.query(
        'UPDATE ledger_entries SET category_id = $2, updated_at = now() WHERE id = $1',
        [entryId, category.rows[0].id],
      );
    });
    res.json({ entryId, program: body.program });
  });

  // Undo: the deposit goes back to its category from before (or to none if that category is gone).
  router.delete('/marks/:entryId', async (req, res) => {
    const entryId = parseId(req.params.entryId, 'entry');
    await inTransaction(pool, async (client) => {
      const removed = await client.query<{ previous_category_id: number | null }>(
        'DELETE FROM ledger_support_marks WHERE entry_id = $1 RETURNING previous_category_id',
        [entryId],
      );
      if (!removed.rows[0]) throw new HttpError(404, 'This deposit is not marked as support');
      await client.query(
        `UPDATE ledger_entries SET updated_at = now(),
           category_id = (SELECT id FROM ledger_categories WHERE id = $2 AND kind = 'income')
         WHERE id = $1`,
        [entryId, removed.rows[0].previous_category_id],
      );
    });
    res.status(204).end();
  });

  return router;
}
