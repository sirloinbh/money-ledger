import { Router } from 'express';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod/v4';

import { MAX_WON, MAX_WON_TEXT, serviceDate } from '../contract.js';
import { onlyRow } from '../data/rows.js';
import { inTransaction } from '../db.js';
import { won } from '../money.js';
import { HttpError } from '../standard/http.js';
import type { ObjectStorage } from '../storage.js';
import { cardDeductionFor } from './card-deduction.js';
import { payslipsOfYear } from './payslips.js';
import { deleteEntryRow, removeStoredFiles } from './photos.js';

// #392 The year-end tax settlement result of a tax year. The result is the tax already withheld minus the determined
// tax: positive is a refund (income, category Tax refund), negative is extra tax (expense, category Tax paid), zero
// posts nothing. It is posted once, in the payment month; editing the record updates that entry (or replaces it when
// the result changes from refund to extra tax). The record is shown next to the payslips' totals and the card
// deduction estimate, and the screen reminds from January to March when last year has no record.

// The stored names of the default categories (migration 059; the screen shows "Tax refund" and "Tax paid").
const refundCategoryName = '세금 환급';
const paidCategoryName = '납부 세금';

const wholeWon = (label: string) =>
  z
    .number({ error: `Enter ${label} as a number` })
    .max(MAX_WON, { error: `Enter ${label} of ${MAX_WON_TEXT} or less`, abort: true })
    .int(`Enter ${label} as a whole number of won`)
    .min(0, `${label.charAt(0).toUpperCase()}${label.slice(1)} must be ₩0 or more`);

const year = z
  .number({ error: 'Enter the tax year as a number' })
  .int('The year is not valid')
  .min(2000, 'The year is not valid')
  .max(2100, 'The year is not valid');

export const settlementBody = z
  .object(
    {
      year,
      totalSalary: wholeWon('the total salary'),
      determinedTax: wholeWon('the determined tax'),
      withheldTax: wholeWon('the withheld tax'),
      payMonth: z
        .string({ error: 'Enter the payment month as YYYY-MM' })
        .regex(/^20\d{2}-(0[1-9]|1[0-2])$/, 'Enter the payment month as YYYY-MM'),
      // The day the refund arrives or the tax is paid. Left out: the 25th of the payment month.
      payDate: z.optional(serviceDate),
      note: z
        .string({ error: 'The note must be text' })
        .trim()
        .max(500, 'The note must be 500 characters or fewer')
        .default(''),
    },
    { error: 'The request body must be a JSON object' },
  )
  .refine(
    (body) => {
      const payYear = Number(body.payMonth.slice(0, 4));
      return payYear >= body.year && payYear <= body.year + 2;
    },
    { error: 'The payment month must be within two years after the tax year', path: ['payMonth'] },
  );
type SettlementBody = z.infer<typeof settlementBody>;

export const yearQuery = z.object(
  {
    year: z
      .string()
      .regex(/^20\d{2}$/, 'The year is not valid')
      .optional(),
  },
  { error: 'The query is not valid' },
);

type Row = {
  tax_year: number;
  total_salary: string;
  determined_tax: string;
  withheld_tax: string;
  pay_month: string;
  pay_date: string;
  note: string;
  entry_id: number | null;
};

const select = `SELECT tax_year, total_salary::text, determined_tax::text, withheld_tax::text, pay_month,
  to_char(pay_date, 'YYYY-MM-DD') AS pay_date, note, entry_id FROM ledger_tax_settlements`;

/** Refund (positive) or extra tax (negative): withheld tax minus determined tax, in whole won. */
export const resultOf = (withheldTax: number, determinedTax: number) => withheldTax - determinedTax;

function present(row: Row) {
  const totalSalary = won(row.total_salary);
  const determinedTax = won(row.determined_tax);
  const withheldTax = won(row.withheld_tax);
  const result = resultOf(withheldTax, determinedTax);
  return {
    year: row.tax_year,
    totalSalary,
    determinedTax,
    withheldTax,
    result,
    kind: result > 0 ? ('refund' as const) : result < 0 ? ('extra' as const) : ('none' as const),
    payMonth: row.pay_month,
    payDate: row.pay_date,
    note: row.note,
    entryId: row.entry_id,
  };
}

/** The settlement of a year with the numbers it is compared to; `settlement` is null until it is saved. */
async function settlementOf(db: Pick<Pool, 'query'>, taxYear: number) {
  const [saved, payslips, card] = await Promise.all([
    db.query<Row>(`${select} WHERE tax_year = $1`, [taxYear]),
    payslipsOfYear(db, taxYear),
    cardDeductionFor(db, taxYear),
  ]);
  const settlement = saved.rows[0] ? present(saved.rows[0]) : null;
  const fromPayslips = payslips.yearToDate;
  const hasPayslips = fromPayslips.count > 0;
  return {
    year: taxYear,
    settlement,
    // The same figures from the payslips and the card deduction estimate, and the differences to the record
    // (record minus payslips); null while there is nothing to compare.
    comparison: {
      payslips: hasPayslips
        ? {
            count: fromPayslips.count,
            totalPay: fromPayslips.totalPay,
            withheldTax: fromPayslips.tax,
          }
        : null,
      salaryDifference:
        settlement && hasPayslips ? settlement.totalSalary - fromPayslips.totalPay : null,
      withheldTaxDifference:
        settlement && hasPayslips ? settlement.withheldTax - fromPayslips.tax : null,
      cardDeduction: card.estimate?.deduction ?? null,
    },
  };
}

async function categoryId(client: PoolClient, kind: 'income' | 'expense', name: string) {
  const { rows } = await client.query<{ id: number }>(
    'SELECT id FROM ledger_categories WHERE kind = $1 AND name = $2 AND NOT hidden',
    [kind, name],
  );
  return rows[0]?.id ?? null;
}

/**
 * Posts, updates or removes the entry of a settlement so it matches its result. Returns the entry id or null, and the
 * stored photos of a removed entry.
 */
async function postEntry(
  client: PoolClient,
  entryId: number | null,
  body: SettlementBody,
  date: string,
): Promise<{ entryId: number | null; photoKeys: string[] }> {
  const result = resultOf(body.withheldTax, body.determinedTax);
  if (result === 0) {
    return {
      entryId: null,
      photoKeys: entryId === null ? [] : await deleteEntryRow(client, entryId),
    };
  }
  const kind = result > 0 ? 'income' : 'expense';
  const category = await categoryId(
    client,
    kind,
    result > 0 ? refundCategoryName : paidCategoryName,
  );
  const memo = `${result > 0 ? 'Tax refund' : 'Tax paid'} ${body.year}`;
  const amount = Math.abs(result);
  if (entryId !== null) {
    // Kind and category change together, so the (category, kind) key holds when a refund becomes extra tax.
    const updated = await client.query(
      `UPDATE ledger_entries SET entry_date = $2, kind = $3, amount = $4, category_id = $5, memo = $6,
         payment_method = NULL, updated_at = now() WHERE id = $1`,
      [entryId, date, kind, amount, category, memo],
    );
    if (updated.rowCount) return { entryId, photoKeys: [] };
  }
  const created = await client.query<{ id: number }>(
    `INSERT INTO ledger_entries (entry_date, kind, amount, category_id, memo) VALUES ($1, $2, $3, $4, $5)
     RETURNING id`,
    [date, kind, amount, category, memo],
  );
  return { entryId: onlyRow(created.rows).id, photoKeys: [] };
}

export function settlementRouter(
  pool: Pool,
  { today, storage }: { today: () => string; storage?: ObjectStorage | undefined },
) {
  const router = Router();

  router.get('/', async (req, res) => {
    const query = yearQuery.parse(req.query);
    res.json(
      await settlementOf(pool, query.year ? Number(query.year) : Number(today().slice(0, 4)) - 1),
    );
  });

  // One record per tax year: saving again edits it and its entry.
  router.put('/', async (req, res) => {
    const body = settlementBody.parse(req.body);
    const date = body.payDate ?? `${body.payMonth}-25`;
    const removedKeys = await inTransaction(pool, async (client) => {
      const old = await client.query<{ entry_id: number | null }>(
        'SELECT entry_id FROM ledger_tax_settlements WHERE tax_year = $1 FOR UPDATE',
        [body.year],
      );
      const { entryId, photoKeys } = await postEntry(
        client,
        old.rows[0]?.entry_id ?? null,
        body,
        date,
      );
      await client.query(
        `INSERT INTO ledger_tax_settlements
           (tax_year, total_salary, determined_tax, withheld_tax, pay_month, pay_date, note, entry_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (user_id, tax_year) DO UPDATE SET total_salary = EXCLUDED.total_salary,
           determined_tax = EXCLUDED.determined_tax, withheld_tax = EXCLUDED.withheld_tax,
           pay_month = EXCLUDED.pay_month, pay_date = EXCLUDED.pay_date, note = EXCLUDED.note,
           entry_id = EXCLUDED.entry_id, updated_at = now()`,
        [
          body.year,
          body.totalSalary,
          body.determinedTax,
          body.withheldTax,
          body.payMonth,
          date,
          body.note,
          entryId,
        ],
      );
      return photoKeys;
    });
    if (storage) await removeStoredFiles(storage, removedKeys);
    res.json(await settlementOf(pool, body.year));
  });

  // Deleting the record deletes the entry it posted.
  router.delete('/:year', async (req, res) => {
    const taxYear = Number(req.params.year);
    if (!/^20\d{2}$/.test(req.params.year)) throw new HttpError(400, 'The year is not valid');
    const photoKeys = await inTransaction(pool, async (client) => {
      const found = await client.query<{ entry_id: number | null }>(
        'DELETE FROM ledger_tax_settlements WHERE tax_year = $1 RETURNING entry_id',
        [taxYear],
      );
      if (!found.rows[0]) throw new HttpError(404, 'No settlement record for this year');
      const entryId = found.rows[0].entry_id;
      return entryId === null ? [] : deleteEntryRow(client, entryId);
    });
    if (storage) await removeStoredFiles(storage, photoKeys);
    res.status(204).end();
  });

  return router;
}
