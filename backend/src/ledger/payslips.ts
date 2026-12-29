import { Router } from 'express';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod/v4';

import { MAX_WON, MAX_WON_TEXT, serviceDate } from '../contract.js';
import { onlyRow } from '../data/rows.js';
import { inTransaction } from '../db.js';
import { won } from '../money.js';
import { HttpError, parseId } from '../standard/http.js';
import type { ObjectStorage } from '../storage.js';
import { deleteEntryRow, removeStoredFiles } from './photos.js';

// #391 Monthly payslips. A payslip keeps the gross pay, the deduction and bonus lines and the net pay; the lines must
// add up (gross + bonuses - deductions = net, whole won). Saving one posts the net pay as one salary income entry for
// the pay month, and editing it updates that same entry. The year-to-date totals feed the card deduction estimate.

/** The standard deduction names. Any other deduction is `other` with a name. */
const deductionCodes = [
  'income_tax',
  'local_income_tax',
  'national_pension',
  'health_insurance',
  'long_term_care',
  'employment_insurance',
] as const;
const taxCodes = new Set<string>(['income_tax', 'local_income_tax']);

// The stored name of the default "Salary" category (migration 002; the screen shows "Salary").
const salaryCategoryName = '급여';

const wholeWon = (label: string) =>
  z
    .number({ error: `Enter ${label} as a number` })
    .max(MAX_WON, { error: `Enter ${label} of ${MAX_WON_TEXT} or less`, abort: true })
    .int(`Enter ${label} as a whole number of won`);

const lineBody = z
  .object(
    {
      kind: z.enum(['deduction', 'bonus'], { error: 'Choose deduction or bonus as the line kind' }),
      code: z
        .enum([...deductionCodes, 'other'], { error: 'Choose a standard deduction or other' })
        .default('other'),
      name: z
        .string({ error: 'The line name must be text' })
        .trim()
        .max(30, 'The line name must be 30 characters or fewer')
        .optional(),
      amount: wholeWon('the line amount').min(1, 'The line amount must be more than ₩0'),
    },
    { error: 'Each line must be a JSON object' },
  )
  .superRefine((line, ctx) => {
    if (line.kind === 'bonus' && line.code !== 'other')
      ctx.addIssue({
        code: 'custom',
        message: 'A bonus line has no standard name',
        path: ['code'],
      });
    if (line.code === 'other' && !line.name)
      ctx.addIssue({ code: 'custom', message: 'Name the line', path: ['name'] });
  });

export const payslipBody = z.object(
  {
    payMonth: z
      .string({ error: 'Enter the pay month as YYYY-MM' })
      .regex(/^20\d{2}-(0[1-9]|1[0-2])$/, 'Enter the pay month as YYYY-MM'),
    // The day the pay arrives; the salary entry takes this date. Left out: the 25th of the pay month.
    payDate: z.optional(serviceDate),
    grossPay: wholeWon('the gross pay').min(0, 'The gross pay must be ₩0 or more'),
    netPay: wholeWon('the net pay').min(1, 'The net pay must be more than ₩0'),
    lines: z
      .array(lineBody, { error: 'The lines must be a list' })
      .max(30, 'Use 30 lines or fewer'),
  },
  { error: 'The request body must be a JSON object' },
);
type PayslipBody = z.infer<typeof payslipBody>;

export const yearQuery = z.object(
  {
    year: z
      .string()
      .regex(/^20\d{2}$/, 'The year is not valid')
      .optional(),
  },
  { error: 'The query is not valid' },
);

type PayslipRow = {
  id: number;
  pay_month: string;
  pay_date: string;
  gross_pay: string;
  net_pay: string;
  entry_id: number | null;
};
type LineRow = {
  id: number;
  payslip_id: number;
  kind: 'deduction' | 'bonus';
  code: string;
  name: string | null;
  amount: string;
};

/** The sum a payslip must reach: gross pay + bonuses - deductions. */
export function expectedNet(body: Pick<PayslipBody, 'grossPay' | 'lines'>) {
  let net = body.grossPay;
  for (const line of body.lines) net += line.kind === 'bonus' ? line.amount : -line.amount;
  return net;
}

function present(rows: PayslipRow[], lineRows: LineRow[]) {
  return rows.map((row) => {
    const lines = lineRows
      .filter((line) => line.payslip_id === row.id)
      .map((line) => ({
        id: line.id,
        kind: line.kind,
        code: line.code,
        name: line.name,
        amount: won(line.amount),
      }));
    const bonus = lines.filter((l) => l.kind === 'bonus').reduce((sum, l) => sum + l.amount, 0);
    const grossPay = won(row.gross_pay);
    return {
      id: row.id,
      payMonth: row.pay_month,
      payDate: row.pay_date,
      grossPay,
      // Base pay plus bonuses: what the card deduction calls the total salary.
      totalPay: grossPay + bonus,
      netPay: won(row.net_pay),
      entryId: row.entry_id,
      lines,
    };
  });
}

export type Payslip = ReturnType<typeof present>[number];

/** Year-to-date totals; tax is income tax + local income tax, insurance is pension + health + care + employment. */
export function totals(payslips: Payslip[]) {
  const sum = {
    count: payslips.length,
    totalPay: 0,
    tax: 0,
    insurance: 0,
    deductions: 0,
    netPay: 0,
  };
  for (const payslip of payslips) {
    sum.totalPay += payslip.totalPay;
    sum.netPay += payslip.netPay;
    for (const line of payslip.lines) {
      if (line.kind !== 'deduction') continue;
      sum.deductions += line.amount;
      if (taxCodes.has(line.code)) sum.tax += line.amount;
      else if (line.code !== 'other') sum.insurance += line.amount;
    }
  }
  return sum;
}

export async function payslipsOfYear(db: Pick<Pool, 'query'>, year: number) {
  const { rows } = await db.query<PayslipRow>(
    `SELECT id, pay_month, to_char(pay_date, 'YYYY-MM-DD') AS pay_date, gross_pay::text, net_pay::text, entry_id
     FROM ledger_payslips WHERE pay_month >= $1 AND pay_month <= $2 ORDER BY pay_month`,
    [`${year}-01`, `${year}-12`],
  );
  const lines = rows.length
    ? await db.query<LineRow>(
        `SELECT id, payslip_id, kind, code, name, amount::text FROM ledger_payslip_lines
         WHERE payslip_id = ANY($1) ORDER BY payslip_id, position`,
        [rows.map((row) => row.id)],
      )
    : { rows: [] as LineRow[] };
  const payslips = present(rows, lines.rows);
  return { year, payslips, yearToDate: totals(payslips) };
}

/** The salary category's id, or null when it was renamed or hidden (the entry is then uncategorized). */
async function salaryCategory(client: PoolClient) {
  const { rows } = await client.query<{ id: number }>(
    `SELECT id FROM ledger_categories WHERE kind = 'income' AND name = $1 AND NOT hidden`,
    [salaryCategoryName],
  );
  return rows[0]?.id ?? null;
}

async function writeLines(client: PoolClient, id: number, lines: PayslipBody['lines']) {
  await client.query('DELETE FROM ledger_payslip_lines WHERE payslip_id = $1', [id]);
  for (const [position, line] of lines.entries()) {
    await client.query(
      `INSERT INTO ledger_payslip_lines (payslip_id, position, kind, code, name, amount)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [id, position, line.kind, line.code, line.code === 'other' ? line.name : null, line.amount],
    );
  }
}

/** Updates the salary entry of the payslip, or creates it when it was never made or was deleted. */
async function postEntry(
  client: PoolClient,
  id: number,
  entryId: number | null,
  body: PayslipBody,
  date: string,
) {
  const memo = `Payslip ${body.payMonth}`;
  if (entryId !== null) {
    const updated = await client.query(
      `UPDATE ledger_entries SET entry_date = $2, amount = $3, memo = $4, updated_at = now()
       WHERE id = $1 AND kind = 'income'`,
      [entryId, date, body.netPay, memo],
    );
    if (updated.rowCount) return;
  }
  const created = await client.query<{ id: number }>(
    `INSERT INTO ledger_entries (entry_date, kind, amount, category_id, memo)
     VALUES ($1, 'income', $2, $3, $4) RETURNING id`,
    [date, body.netPay, await salaryCategory(client), memo],
  );
  await client.query('UPDATE ledger_payslips SET entry_id = $2 WHERE id = $1', [
    id,
    onlyRow(created.rows).id,
  ]);
}

const duplicateMonth = 'A payslip for this pay month already exists';

/** Refuses lines that do not add up; returns the date of the salary entry. */
function check(body: PayslipBody) {
  const net = expectedNet(body);
  if (net !== body.netPay)
    throw new HttpError(
      422,
      `The lines do not add up: gross pay plus bonuses minus deductions is ₩${net.toLocaleString('en-US')}, not the net pay`,
    );
  return body.payDate ?? `${body.payMonth}-25`;
}

export function payslipsRouter(
  pool: Pool,
  { today, storage }: { today: () => string; storage?: ObjectStorage | undefined },
) {
  const router = Router();
  const one = async (payMonth: string, id: number) =>
    (await payslipsOfYear(pool, Number(payMonth.slice(0, 4)))).payslips.find((p) => p.id === id);

  router.get('/', async (req, res) => {
    const query = yearQuery.parse(req.query);
    res.json(
      await payslipsOfYear(pool, query.year ? Number(query.year) : Number(today().slice(0, 4))),
    );
  });

  router.post('/', async (req, res) => {
    const body = payslipBody.parse(req.body);
    const date = check(body);
    const id = await inTransaction(pool, async (client) => {
      const inserted = await client.query<{ id: number }>(
        `INSERT INTO ledger_payslips (pay_month, pay_date, gross_pay, net_pay) VALUES ($1, $2, $3, $4)
         ON CONFLICT (user_id, pay_month) DO NOTHING RETURNING id`,
        [body.payMonth, date, body.grossPay, body.netPay],
      );
      if (!inserted.rows[0]) throw new HttpError(409, duplicateMonth);
      const created = inserted.rows[0].id;
      await writeLines(client, created, body.lines);
      await postEntry(client, created, null, body, date);
      return created;
    });
    res.status(201).json({ payslip: await one(body.payMonth, id) });
  });

  router.put('/:id', async (req, res) => {
    const id = parseId(req.params.id, 'payslip');
    const body = payslipBody.parse(req.body);
    const date = check(body);
    await inTransaction(pool, async (client) => {
      const found = await client.query<{ entry_id: number | null }>(
        'SELECT entry_id FROM ledger_payslips WHERE id = $1 FOR UPDATE',
        [id],
      );
      if (!found.rows[0]) throw new HttpError(404, 'Payslip not found');
      try {
        await client.query(
          `UPDATE ledger_payslips SET pay_month = $2, pay_date = $3, gross_pay = $4, net_pay = $5, updated_at = now()
           WHERE id = $1`,
          [id, body.payMonth, date, body.grossPay, body.netPay],
        );
      } catch (error) {
        if ((error as { code?: unknown }).code === '23505')
          throw new HttpError(409, duplicateMonth);
        throw error;
      }
      await writeLines(client, id, body.lines);
      await postEntry(client, id, found.rows[0].entry_id, body, date);
    });
    res.json({ payslip: await one(body.payMonth, id) });
  });

  // Deleting a payslip deletes the salary entry it posted.
  router.delete('/:id', async (req, res) => {
    const id = parseId(req.params.id, 'payslip');
    const photoKeys = await inTransaction(pool, async (client) => {
      const found = await client.query<{ entry_id: number | null }>(
        'DELETE FROM ledger_payslips WHERE id = $1 RETURNING entry_id',
        [id],
      );
      if (!found.rows[0]) throw new HttpError(404, 'Payslip not found');
      const entryId = found.rows[0].entry_id;
      return entryId === null ? [] : deleteEntryRow(client, entryId);
    });
    if (storage) await removeStoredFiles(storage, photoKeys);
    res.status(204).end();
  });

  return router;
}
