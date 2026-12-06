import { Router } from 'express';
import type { Pool } from 'pg';
import { z } from 'zod/v4';

import { MAX_WON, MAX_WON_TEXT } from '../contract.js';
import { onlyRow } from '../data/rows.js';
import { won } from '../money.js';
import { HttpError, parseId } from '../standard/http.js';
import { supportCategoryName } from './support.js';

// #432 Expected government support payments the owner enters by hand (name, month of the year, optional amount).
// For a year each reminder is `paid` when a deposit marked as support (#431) with the same program name (ignoring
// case) is dated in that year, otherwise `missed` after its month, `due` in its month and `upcoming` before it.
// An inactive reminder is listed as `inactive` and never reminds.

export const reminderBody = z.object(
  {
    name: z
      .string({ error: 'Enter the program name' })
      .trim()
      .min(1, 'Enter the program name')
      .max(100, 'The program name must be 100 characters or fewer'),
    month: z
      .number({ error: 'Enter the month as a number from 1 to 12' })
      .int('Enter the month as a number from 1 to 12')
      .min(1, 'Enter the month as a number from 1 to 12')
      .max(12, 'Enter the month as a number from 1 to 12'),
    amount: z
      .number({ error: 'Enter the amount as a number' })
      .max(MAX_WON, { error: `Enter an amount of ${MAX_WON_TEXT} or less`, abort: true })
      .int('Enter the amount as a whole number of won')
      .min(0, 'The amount must be 0 or more')
      .nullable()
      .default(null),
    note: z
      .string({ error: 'The note must be text' })
      .trim()
      .max(500, 'The note must be 500 characters or fewer')
      .default(''),
    active: z.boolean({ error: 'The active flag is not valid' }).default(true),
  },
  { error: 'The request body must be a JSON object' },
);

export const remindersQuery = z.object(
  {
    year: z
      .string()
      .regex(/^20\d{2}$/, 'The year is not valid')
      .optional(),
  },
  { error: 'The query is not valid' },
);

type Row = {
  id: number;
  name: string;
  expected_month: number;
  expected_amount: string | null;
  note: string;
  active: boolean;
  paid_amount: string | null;
};

export type ReminderState = 'paid' | 'due' | 'missed' | 'upcoming' | 'inactive';

/** The state of a reminder for `year`, given the service date `today` (YYYY-MM-DD). */
export function reminderState(
  active: boolean,
  paid: boolean,
  month: number,
  year: number,
  today: string,
): ReminderState {
  if (!active) return 'inactive';
  if (paid) return 'paid';
  const nowYear = Number(today.slice(0, 4));
  const nowMonth = Number(today.slice(5, 7));
  if (year < nowYear) return 'missed';
  if (year > nowYear) return 'upcoming';
  if (month < nowMonth) return 'missed';
  return month === nowMonth ? 'due' : 'upcoming';
}

async function remindersOf(db: Pick<Pool, 'query'>, year: number, today: string) {
  const { rows } = await db.query<Row>(
    `SELECT r.id, r.name, r.expected_month, r.expected_amount::text, r.note, r.active,
       (SELECT sum(e.amount)::text
        FROM ledger_support_marks m
        JOIN ledger_entries e ON e.id = m.entry_id AND e.kind = 'income'
        JOIN ledger_categories c ON c.id = e.category_id AND c.name = $2
        WHERE lower(m.program) = lower(r.name)
          AND e.entry_date >= make_date($1, 1, 1) AND e.entry_date < make_date($1 + 1, 1, 1)) AS paid_amount
     FROM ledger_support_reminders r ORDER BY r.expected_month, r.name, r.id`,
    [year, supportCategoryName],
  );
  return {
    year,
    reminders: rows.map((row) => ({
      id: row.id,
      name: row.name,
      month: row.expected_month,
      amount: row.expected_amount === null ? null : won(row.expected_amount),
      note: row.note,
      active: row.active,
      paidAmount: row.paid_amount === null ? null : won(row.paid_amount),
      state: reminderState(row.active, row.paid_amount !== null, row.expected_month, year, today),
    })),
  };
}

export function supportRemindersRouter(pool: Pool, { today }: { today: () => string }) {
  const router = Router();

  router.get('/', async (req, res) => {
    const query = remindersQuery.parse(req.query);
    const now = today();
    res.json(
      await remindersOf(pool, query.year ? Number(query.year) : Number(now.slice(0, 4)), now),
    );
  });

  router.post('/', async (req, res) => {
    const body = reminderBody.parse(req.body);
    const { rows } = await pool.query<{ id: number }>(
      `INSERT INTO ledger_support_reminders (name, expected_month, expected_amount, note, active)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [body.name, body.month, body.amount, body.note, body.active],
    );
    res.status(201).json({ id: onlyRow(rows).id });
  });

  router.put('/:id', async (req, res) => {
    const id = parseId(req.params.id, 'reminder');
    const body = reminderBody.parse(req.body);
    const updated = await pool.query(
      `UPDATE ledger_support_reminders SET name = $2, expected_month = $3, expected_amount = $4, note = $5,
         active = $6, updated_at = now() WHERE id = $1`,
      [id, body.name, body.month, body.amount, body.note, body.active],
    );
    if (!updated.rowCount) throw new HttpError(404, 'Reminder not found');
    res.json({ id });
  });

  router.delete('/:id', async (req, res) => {
    const id = parseId(req.params.id, 'reminder');
    const deleted = await pool.query('DELETE FROM ledger_support_reminders WHERE id = $1', [id]);
    if (!deleted.rowCount) throw new HttpError(404, 'Reminder not found');
    res.status(204).end();
  });

  return router;
}
