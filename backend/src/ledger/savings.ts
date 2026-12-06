import { Router } from 'express';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod/v4';

import { MAX_WON, MAX_WON_TEXT, RATE_PATTERN } from '../contract.js';
import { onlyRow } from '../data/rows.js';
import { inTransaction } from '../db.js';
import { won } from '../money.js';
import { HttpError, parseId } from '../standard/http.js';
import { monthField } from './month.js';

// #390 Installment savings (jeokgeum), database/migrations/061_installment_savings.sql. Each month an account adds one
// deposit on its day: a ledger entry of the kind `transfer` (user decision 2026-11-29: not spending, so summaries,
// reports, budgets and trends skip it) that also raises the cash asset by the deposit. The app on open and the daily
// job add every due deposit, skipped months included (the pattern of fixed costs, #43, and loans, #389). A month
// after the last deposit the account matures: the interest is added to the cash asset and recorded as interest
// income (portfolio_income, #295) once, and the account is finished. The interest comes from the SQL function
// savings_interest (numeric math). An account is registered with its first deposit in this month or later; one that
// already runs is registered for the months that are left.

const objectBody = { error: 'The request body must be a JSON object' };

const name = z
  .string({ error: 'Enter a name' })
  .trim()
  .min(1, 'Enter a name')
  .max(30, 'The name must be 30 characters or fewer');
const monthlyAmount = z
  .number({ error: 'Enter the monthly deposit as a number' })
  .max(MAX_WON, { error: `Enter an amount of ${MAX_WON_TEXT} or less`, abort: true })
  .int('Enter the monthly deposit as a whole number of won')
  .min(1, 'The monthly deposit must be at least ₩1');
const rate = z
  .string({ error: 'Send the yearly rate as a decimal string' })
  .regex(RATE_PATTERN, {
    error: 'Enter the yearly rate in percent with up to 4 decimal digits',
    abort: true,
  })
  .refine((value) => Number(value) <= 100, 'The yearly rate must be 100% or less');
const depositDay = z
  .number({ error: 'Enter the deposit day as a number' })
  .int('Enter the deposit day as a whole number')
  .min(1, 'Enter a day between 1 and 31')
  .max(31, 'Enter a day between 1 and 31');

export const createBody = z.object(
  {
    name,
    monthlyAmount,
    depositDay,
    startMonth: monthField('the first deposit month'),
    termMonths: z
      .number({ error: 'Enter the term in months as a number' })
      .int('Enter the term as a whole number of months')
      .min(1, 'The term must be at least 1 month')
      .max(120, 'Enter a term of 120 months or less'),
    annualRate: rate,
    interestType: z.enum(['simple', 'compound'], { error: 'Choose simple or compound interest' }),
    assetId: z
      .number({ error: 'Choose the cash asset' })
      .int('Choose the cash asset')
      .positive('Choose the cash asset')
      .max(Number.MAX_SAFE_INTEGER, 'Choose the cash asset'),
  },
  objectBody,
);
export const updateBody = z
  .object({ name: name.optional(), depositDay: depositDay.optional() }, objectBody)
  .refine((body) => Object.values(body).some((value) => value !== undefined), {
    error: 'Nothing to change',
  });

/** How far ahead the first deposit month can be. */
const maxFutureMonths = 12;
const monthIndex = (value: string) => Number(value.slice(0, 4)) * 12 + Number(value.slice(5, 7));

/** The 1st of the month `count` months after `first` (YYYY-MM-DD). */
const addMonths = (first: string, count: number) => {
  const index = monthIndex(first) - 1 + count;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}-01`;
};
/** The deposit date inside a month: the day, or the month's last day when the day is past its end. */
const dateIn = (firstOfMonth: string, day: number) => {
  const last = new Date(
    Date.UTC(Number(firstOfMonth.slice(0, 4)), Number(firstOfMonth.slice(5, 7)), 0),
  ).getUTCDate();
  return `${firstOfMonth.slice(0, 8)}${String(Math.min(day, last)).padStart(2, '0')}`;
};

type Row = {
  id: number;
  name: string;
  monthly_amount: string;
  deposit_day: number;
  start_month: string;
  term_months: number;
  annual_rate: string;
  interest_type: 'simple' | 'compound';
  asset_id: number | null;
  asset_name: string | null;
  matured_on: string | null;
  interest_paid: string | null;
  deposits: number;
  deposited: string;
  expected_interest: string;
};

const savingsSql = `
  SELECT s.id, s.name, s.monthly_amount::text, s.deposit_day, to_char(s.start_month, 'YYYY-MM-DD') AS start_month,
         s.term_months, s.annual_rate::text, s.interest_type, s.asset_id, a.name AS asset_name,
         to_char(s.matured_on, 'YYYY-MM-DD') AS matured_on, s.interest_paid::text,
         (SELECT count(*)::int FROM ledger_savings_runs r WHERE r.savings_id = s.id) AS deposits,
         (SELECT coalesce(sum(r.amount), 0)::text FROM ledger_savings_runs r WHERE r.savings_id = s.id) AS deposited,
         savings_interest(s.monthly_amount, s.annual_rate, s.term_months, s.interest_type)::text AS expected_interest
  FROM ledger_savings s
  LEFT JOIN portfolio_assets a ON a.id = s.asset_id`;

/** Adds every due deposit and maturity in one transaction (the app on open and the daily job). Returns how many. */
export const addDueSavings = (pool: Pool, today: string) =>
  inTransaction(pool, async (client) => {
    // An account whose asset is gone, not a won cash asset, or without a balance adds nothing.
    const accounts = await client.query<{
      id: number;
      name: string;
      monthly_amount: string;
      deposit_day: number;
      start_month: string;
      term_months: number;
      annual_rate: string;
      interest_type: string;
      asset_id: number;
      matured_on: string | null;
    }>(
      `SELECT s.id, s.name, s.monthly_amount::text, s.deposit_day, to_char(s.start_month, 'YYYY-MM-DD') AS start_month,
              s.term_months, s.annual_rate::text, s.interest_type, s.asset_id,
              to_char(s.matured_on, 'YYYY-MM-DD') AS matured_on
       FROM ledger_savings s JOIN portfolio_assets a ON a.id = s.asset_id
       WHERE s.matured_on IS NULL AND a.asset_type = 'cash' AND a.currency = 'KRW' AND a.value_krw IS NOT NULL
       ORDER BY s.id FOR UPDATE OF s`,
    );
    let added = 0;
    for (const account of accounts.rows) {
      // Counted after the row lock is held, as its own statement: a count inside the locking SELECT would use the
      // snapshot from before the wait, miss the deposits a simultaneous request just committed, and then add them
      // again and fail on the unique month (a 409, #490).
      const runs = await client.query<{ deposits: number }>(
        'SELECT count(*)::int AS deposits FROM ledger_savings_runs WHERE savings_id = $1',
        [account.id],
      );
      let done = onlyRow(runs.rows).deposits;
      while (done < account.term_months) {
        const month = addMonths(account.start_month, done);
        const date = dateIn(month, account.deposit_day);
        if (date > today) break;
        const entry = await client.query<{ id: number }>(
          `INSERT INTO ledger_entries (entry_date, kind, amount, category_id, memo)
           VALUES ($1, 'transfer', $2, NULL, $3) RETURNING id`,
          [date, account.monthly_amount, account.name],
        );
        await client.query(
          `INSERT INTO ledger_savings_runs (savings_id, month, amount, entry_id) VALUES ($1, $2::date, $3, $4)`,
          [account.id, month, account.monthly_amount, onlyRow(entry.rows).id],
        );
        await client.query(
          `UPDATE portfolio_assets SET value_krw = value_krw + $2::bigint, updated_at = now() WHERE id = $1`,
          [account.asset_id, account.monthly_amount],
        );
        done += 1;
        added += 1;
      }
      // Matured: a month after the last deposit, on the deposit day.
      const maturity = dateIn(
        addMonths(account.start_month, account.term_months),
        account.deposit_day,
      );
      if (done === account.term_months && maturity <= today) {
        const { rows } = await client.query<{ interest: string }>(
          'SELECT savings_interest($1::numeric, $2::numeric, $3::int, $4)::text AS interest',
          [account.monthly_amount, account.annual_rate, account.term_months, account.interest_type],
        );
        const interest = onlyRow(rows).interest;
        if (interest !== '0') {
          await client.query(
            `UPDATE portfolio_assets SET value_krw = value_krw + $2::bigint, updated_at = now() WHERE id = $1`,
            [account.asset_id, interest],
          );
          await client.query(
            `INSERT INTO portfolio_income (asset_id, kind, received_on, currency, amount_krw, memo)
             VALUES ($1, 'interest', $2::date, 'KRW', $3, $4)`,
            [account.asset_id, maturity, interest, account.name],
          );
        }
        await client.query(
          'UPDATE ledger_savings SET matured_on = $2::date, interest_paid = $3, updated_at = now() WHERE id = $1',
          [account.id, maturity, interest],
        );
        added += 1;
      }
    }
    return added;
  });

/** The asset must be a won cash asset that holds a balance. FOR SHARE: it cannot change type until this commits. */
async function checkAsset(client: PoolClient, assetId: number) {
  const { rows } = await client.query<{
    asset_type: string;
    currency: string;
    value_krw: string | null;
  }>('SELECT asset_type, currency, value_krw::text FROM portfolio_assets WHERE id = $1 FOR SHARE', [
    assetId,
  ]);
  if (rows.length === 0) throw new HttpError(422, 'Choose a cash asset');
  if (onlyRow(rows).asset_type !== 'cash') throw new HttpError(422, 'Choose an asset of type cash');
  if (onlyRow(rows).currency !== 'KRW' || onlyRow(rows).value_krw === null) {
    throw new HttpError(422, 'The cash asset must be in won and hold a balance');
  }
}

async function describe(client: Pool | PoolClient, row: Row) {
  const goals = row.asset_id
    ? await client.query<{ id: number; name: string }>(
        'SELECT id, name FROM savings_goals WHERE asset_id = $1 ORDER BY id',
        [row.asset_id],
      )
    : { rows: [] };
  const finished = row.matured_on !== null;
  const nextMonth = addMonths(row.start_month, row.deposits);
  return {
    id: row.id,
    name: row.name,
    monthlyAmount: won(row.monthly_amount),
    depositDay: row.deposit_day,
    startMonth: row.start_month.slice(0, 7),
    termMonths: row.term_months,
    annualRate: row.annual_rate,
    interestType: row.interest_type,
    assetId: row.asset_id,
    assetName: row.asset_name,
    depositsMade: row.deposits,
    deposited: won(row.deposited),
    expectedInterest: won(row.expected_interest),
    // A month after the last deposit, on the deposit day.
    maturityDate: dateIn(addMonths(row.start_month, row.term_months), row.deposit_day),
    // null once every deposit is made.
    nextDeposit: row.deposits < row.term_months ? dateIn(nextMonth, row.deposit_day) : null,
    finished,
    interestPaid: row.interest_paid === null ? null : won(row.interest_paid),
    goals: goals.rows,
  };
}

const selectOne = async (client: Pool | PoolClient, savingsId: number) => {
  const { rows } = await client.query<Row>(`${savingsSql} WHERE s.id = $1`, [savingsId]);
  if (rows.length === 0) throw new HttpError(404, 'Savings account not found');
  return describe(client, onlyRow(rows));
};

export function savingsRouter(pool: Pool, { today }: { today: () => string }) {
  const router = Router();

  router.get('/', async (_req, res) => {
    const { rows } = await pool.query<Row>(
      `${savingsSql} ORDER BY (s.matured_on IS NOT NULL), s.id`,
    );
    res.json({ savings: await Promise.all(rows.map((row) => describe(pool, row))) });
  });

  router.post('/', async (req, res) => {
    const body = createBody.parse(req.body);
    const nowMonth = monthIndex(today());
    if (monthIndex(body.startMonth) < nowMonth) {
      throw new HttpError(
        422,
        'The first deposit month cannot be in the past. Enter the months that are left',
      );
    }
    if (monthIndex(body.startMonth) > nowMonth + maxFutureMonths) {
      throw new HttpError(
        422,
        `The first deposit month can be at most ${maxFutureMonths} months ahead`,
      );
    }
    const savings = await inTransaction(pool, async (client) => {
      await checkAsset(client, body.assetId);
      const created = await client.query<{ id: number }>(
        `INSERT INTO ledger_savings
           (name, monthly_amount, deposit_day, start_month, term_months, annual_rate, interest_type, asset_id)
         VALUES ($1, $2, $3, $4::date, $5, $6, $7, $8) RETURNING id`,
        [
          body.name,
          body.monthlyAmount,
          body.depositDay,
          `${body.startMonth}-01`,
          body.termMonths,
          body.annualRate,
          body.interestType,
          body.assetId,
        ],
      );
      return selectOne(client, onlyRow(created.rows).id);
    });
    res.status(201).json({ savings });
  });

  // The name and the deposit day (for deposits added after it).
  router.patch('/:id', async (req, res) => {
    const savingsId = parseId(req.params.id, 'savings account');
    const body = updateBody.parse(req.body);
    const savings = await inTransaction(pool, async (client) => {
      const { rowCount } = await client.query(
        `UPDATE ledger_savings SET name = coalesce($2, name), deposit_day = coalesce($3, deposit_day),
           updated_at = now() WHERE id = $1`,
        [savingsId, body.name ?? null, body.depositDay ?? null],
      );
      if (rowCount === 0) throw new HttpError(404, 'Savings account not found');
      return selectOne(client, savingsId);
    });
    res.json({ savings });
  });

  // Removes the account and its schedule. The deposit entries, the interest income and the cash asset stay as they are.
  router.delete('/:id', async (req, res) => {
    const savingsId = parseId(req.params.id, 'savings account');
    const { rowCount } = await pool.query('DELETE FROM ledger_savings WHERE id = $1', [savingsId]);
    if (rowCount === 0) throw new HttpError(404, 'Savings account not found');
    res.status(204).end();
  });

  router.post('/generate', async (_req, res) => {
    res.json({ added: await addDueSavings(pool, today()) });
  });

  return router;
}
