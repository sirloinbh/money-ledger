import { Router } from 'express';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod/v4';

import { MAX_WON, MAX_WON_TEXT, RATE_PATTERN } from '../contract.js';
import { inTransaction } from '../db.js';
import { won } from '../money.js';
import { HttpError, parseId } from '../standard/http.js';
import { monthField } from './month.js';
import {
  countDeposits,
  deleteSavings,
  insertDepositEntry,
  insertDepositRun,
  insertInterestIncome,
  insertSavings,
  markMatured,
  raiseCashAsset,
  type Row,
  selectAssetFlags,
  selectDueAccounts,
  selectGoalsOfAsset,
  selectMaturityInterest,
  selectSavingsList,
  selectSavingsRow,
  updateSavings,
} from './savings-store.js';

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

/** Adds every due deposit and maturity in one transaction (the app on open and the daily job). Returns how many. */
export const addDueSavings = (pool: Pool, today: string) =>
  inTransaction(pool, async (client) => {
    const accounts = await selectDueAccounts(client);
    let added = 0;
    for (const account of accounts) {
      let done = await countDeposits(client, account.id);
      while (done < account.term_months) {
        const month = addMonths(account.start_month, done);
        const date = dateIn(month, account.deposit_day);
        if (date > today) break;
        const entryId = await insertDepositEntry(client, {
          date,
          amount: account.monthly_amount,
          memo: account.name,
        });
        await insertDepositRun(client, {
          savingsId: account.id,
          month,
          amount: account.monthly_amount,
          entryId,
        });
        await raiseCashAsset(client, account.asset_id, account.monthly_amount);
        done += 1;
        added += 1;
      }
      // Matured: a month after the last deposit, on the deposit day.
      const maturity = dateIn(
        addMonths(account.start_month, account.term_months),
        account.deposit_day,
      );
      if (done === account.term_months && maturity <= today) {
        const interest = await selectMaturityInterest(client, account);
        if (interest !== '0') {
          await raiseCashAsset(client, account.asset_id, interest);
          await insertInterestIncome(client, {
            assetId: account.asset_id,
            date: maturity,
            amount: interest,
            memo: account.name,
          });
        }
        await markMatured(client, account.id, maturity, interest);
        added += 1;
      }
    }
    return added;
  });

/** The asset must be a won cash asset that holds a balance. FOR SHARE: it cannot change type until this commits. */
async function checkAsset(client: PoolClient, assetId: number) {
  const asset = await selectAssetFlags(client, assetId);
  if (asset === undefined) throw new HttpError(422, 'Choose a cash asset');
  if (asset.asset_type !== 'cash') throw new HttpError(422, 'Choose an asset of type cash');
  if (asset.currency !== 'KRW' || asset.value_krw === null) {
    throw new HttpError(422, 'The cash asset must be in won and hold a balance');
  }
}

async function describe(client: Pool | PoolClient, row: Row) {
  const goals = row.asset_id ? await selectGoalsOfAsset(client, row.asset_id) : [];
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
    goals,
  };
}

const selectOne = async (client: Pool | PoolClient, savingsId: number) => {
  const row = await selectSavingsRow(client, savingsId);
  if (row === undefined) throw new HttpError(404, 'Savings account not found');
  return describe(client, row);
};

export function savingsRouter(pool: Pool, { today }: { today: () => string }) {
  const router = Router();

  router.get('/', async (_req, res) => {
    const rows = await selectSavingsList(pool);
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
      return selectOne(client, await insertSavings(client, body));
    });
    res.status(201).json({ savings });
  });

  // The name and the deposit day (for deposits added after it).
  router.patch('/:id', async (req, res) => {
    const savingsId = parseId(req.params.id, 'savings account');
    const body = updateBody.parse(req.body);
    const savings = await inTransaction(pool, async (client) => {
      if (!(await updateSavings(client, savingsId, body)))
        throw new HttpError(404, 'Savings account not found');
      return selectOne(client, savingsId);
    });
    res.json({ savings });
  });

  // Removes the account and its schedule. The deposit entries, the interest income and the cash asset stay as they are.
  router.delete('/:id', async (req, res) => {
    const savingsId = parseId(req.params.id, 'savings account');
    if (!(await deleteSavings(pool, savingsId)))
      throw new HttpError(404, 'Savings account not found');
    res.status(204).end();
  });

  router.post('/generate', async (_req, res) => {
    res.json({ added: await addDueSavings(pool, today()) });
  });

  return router;
}
