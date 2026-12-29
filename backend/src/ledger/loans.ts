import { Router } from 'express';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod/v4';

import { MAX_WON, MAX_WON_TEXT, RATE_PATTERN } from '../contract.js';
import { onlyRow } from '../data/rows.js';
import { inTransaction } from '../db.js';
import { won } from '../money.js';
import { HttpError, parseId } from '../standard/http.js';
import type { ObjectStorage } from '../storage.js';
import {
  correctRun,
  deleteLoan,
  entryIsSplit,
  insertCorrectionEntry,
  insertInterestEntry,
  insertLoan,
  insertRun,
  type LoanRow,
  lockLoanCategory,
  lockLoanForCorrection,
  lowerDebtAsset,
  moveDebtAsset,
  type RunRow,
  selectAssetFlags,
  selectCategoryFlags,
  selectDefaultCategoryId,
  selectDueLoans,
  selectLatestRuns,
  selectLoanRow,
  selectLoans,
  selectPlan,
  selectRuns,
  selectRunState,
  setInterestAmount,
  updateLoan,
} from './loans-store.js';
import { monthField } from './month.js';
import { deleteEntryRow, removeStoredFiles } from './photos.js';

// #389 Loans. A loan adds its interest as an expense entry on its payment day each month and lowers a debt asset by
// the principal part (database/migrations/060_loans.sql). The amounts come from the SQL function loan_installment
// (numeric math, round half away from zero), never from JavaScript floating point. The app on open and the daily
// job add every due month, skipped months included (the same pattern as fixed costs, #43). A loan is registered with
// what is owed at its first payment month, which is this month or later, so a month is never added for the past:
// the debt asset already holds the balance of today. The user can type the real amounts of the latest month when the
// bank differs, and later months continue from that balance. A rate change applies to the months added after it.

const objectBody = { error: 'The request body must be a JSON object' };

const name = z
  .string({ error: 'Enter a name' })
  .trim()
  .min(1, 'Enter a name')
  .max(30, 'The name must be 30 characters or fewer');
const wonAmount = (label: string, min: number) =>
  z
    .number({ error: `Enter the ${label} as a number` })
    .max(MAX_WON, { error: `Enter an amount of ${MAX_WON_TEXT} or less`, abort: true })
    .int(`Enter the ${label} as a whole number of won`)
    .min(
      min,
      min > 0 ? `The ${label} must be at least ₩${min}` : `The ${label} must be ₩0 or more`,
    );
const rate = z
  .string({ error: 'Send the yearly rate as a decimal string' })
  .regex(RATE_PATTERN, {
    error: 'Enter the yearly rate in percent with up to 4 decimal digits',
    abort: true,
  })
  .refine((value) => Number(value) <= 100, 'The yearly rate must be 100% or less');
const repayment = z.enum(['equal_payment', 'equal_principal', 'interest_only'], {
  error: 'Choose a repayment type',
});
const termMonths = z
  .number({ error: 'Enter the term in months as a number' })
  .int('Enter the term as a whole number of months')
  .min(1, 'The term must be at least 1 month')
  .max(600, 'Enter a term of 600 months or less');
const paymentDay = z
  .number({ error: 'Enter the payment day as a number' })
  .int('Enter the payment day as a whole number')
  .min(1, 'Enter a day between 1 and 31')
  .max(31, 'Enter a day between 1 and 31');
const id = (label: string) =>
  z.number({ error: label }).int(label).positive(label).max(Number.MAX_SAFE_INTEGER, label);

export const createBody = z.object(
  {
    name,
    principal: wonAmount('amount owed', 1),
    annualRate: rate,
    repayment,
    termMonths,
    paymentDay,
    startMonth: monthField('the first payment month'),
    debtAssetId: id('Choose the debt asset'),
    categoryId: id('Choose an expense category').optional(),
  },
  objectBody,
);
export const updateBody = z
  .object(
    {
      name: name.optional(),
      annualRate: rate.optional(),
      paymentDay: paymentDay.optional(),
      categoryId: id('Choose an expense category').optional(),
    },
    objectBody,
  )
  .refine((body) => Object.values(body).some((value) => value !== undefined), {
    error: 'Nothing to change',
  });
export const correctBody = z.object(
  { interest: wonAmount('interest', 0), principal: wonAmount('principal part', 0) },
  objectBody,
);
const monthParam = z.object({ month: monthField('the month') });

/** How far ahead the first payment month can be. */
const maxFutureMonths = 12;
const monthIndex = (value: string) => Number(value.slice(0, 4)) * 12 + Number(value.slice(5, 7));

/** Months handled so far and what is owed now. Months are consecutive from the start month. */
async function stateOf(client: Pool | PoolClient, loanId: number, principal: string) {
  const state = await selectRunState(client, loanId);
  return { done: state.n, balance: state.balance ?? principal };
}

const addMonths = (first: string, count: number) => {
  const index = monthIndex(first) - 1 + count;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}-01`;
};

/** Adds every due month of every loan in one transaction (the app on open and the daily job). Returns how many. */
export const addDueLoans = (pool: Pool, today: string) =>
  inTransaction(pool, async (client) => {
    const loans = await selectDueLoans(client);
    let added = 0;
    for (const loan of loans) {
      let { done, balance } = await stateOf(client, loan.id, loan.principal);
      while (done < loan.term_months) {
        const first = addMonths(loan.start_month, done);
        const next = onlyRow(
          await selectPlan(client, loan, balance, loan.term_months - done, first, 1),
        );
        if (next.entry_date > today) break;
        const entryId =
          next.interest !== '0'
            ? await insertInterestEntry(client, {
                date: next.entry_date,
                amount: next.interest,
                categoryId: loan.category_id,
                memo: loan.name,
              })
            : null;
        await insertRun(client, {
          loanId: loan.id,
          month: first,
          interest: next.interest,
          principal: next.principal,
          balanceAfter: next.balance_after,
          entryId,
        });
        await lowerDebtAsset(client, loan.debt_asset_id, next.principal);
        balance = next.balance_after;
        done += 1;
        added += 1;
      }
    }
    return added;
  });

/** The default category for interest, or the first visible expense category when it was renamed away. */
async function defaultCategory(client: PoolClient) {
  const found = await selectDefaultCategoryId(client);
  if (found === undefined) throw new HttpError(422, 'Create an expense category first');
  return found;
}

async function checkCategory(client: PoolClient, categoryId: number) {
  const category = await selectCategoryFlags(client, categoryId);
  if (category?.kind !== 'expense') throw new HttpError(422, 'Choose an expense category');
  if (category.hidden) throw new HttpError(422, 'Choose a category that is not hidden');
}

/** The debt asset must be a won debt that holds a balance. */
async function checkAsset(client: PoolClient, assetId: number) {
  const asset = await selectAssetFlags(client, assetId);
  if (asset === undefined) throw new HttpError(422, 'Choose a debt asset');
  if (asset.asset_type !== 'debt') throw new HttpError(422, 'Choose an asset of type debt');
  if (asset.currency !== 'KRW' || asset.value_krw === null) {
    throw new HttpError(422, 'The debt asset must be in won and hold the amount owed');
  }
}

const toRun = (row: RunRow) => ({
  month: row.month,
  interest: won(row.interest),
  principalPaid: won(row.principal_paid),
  balanceAfter: won(row.balance_after),
  entryId: row.entry_id,
  adjusted: row.adjusted,
});

async function describe(client: Pool | PoolClient, loan: LoanRow) {
  const runs = await selectRuns(client, loan.id);
  const done = runs.length;
  const balance = runs.at(-1)?.balance_after ?? loan.principal;
  const left = loan.term_months - done;
  const schedule =
    left > 0
      ? (
          await selectPlan(
            client,
            loan,
            balance,
            left,
            addMonths(loan.start_month, done),
            loan.term_months,
          )
        ).map((row) => ({
          month: row.month,
          date: row.entry_date,
          interest: won(row.interest),
          principal: won(row.principal),
          balanceAfter: won(row.balance_after),
        }))
      : [];
  return {
    id: loan.id,
    name: loan.name,
    principal: won(loan.principal),
    annualRate: loan.annual_rate,
    repayment: loan.repayment,
    termMonths: loan.term_months,
    paymentDay: loan.payment_day,
    startMonth: loan.start_month.slice(0, 7),
    debtAssetId: loan.debt_asset_id,
    debtAssetName: loan.debt_asset_name,
    categoryId: loan.category_id,
    categoryName: loan.category_name,
    categoryHidden: loan.category_hidden,
    balance: won(balance),
    paidMonths: done,
    paid: runs.map(toRun),
    schedule,
  };
}

const selectLoan = async (client: Pool | PoolClient, loanId: number) => {
  const row = await selectLoanRow(client, loanId);
  if (row === undefined) throw new HttpError(404, 'Loan not found');
  return describe(client, row);
};

export function loansRouter(
  pool: Pool,
  { today, storage }: { today: () => string; storage?: ObjectStorage | undefined },
) {
  const router = Router();

  router.get('/', async (_req, res) => {
    const rows = await selectLoans(pool);
    res.json({ loans: await Promise.all(rows.map((loan) => describe(pool, loan))) });
  });

  router.post('/', async (req, res) => {
    const body = createBody.parse(req.body);
    const nowMonth = monthIndex(today());
    if (monthIndex(body.startMonth) < nowMonth) {
      throw new HttpError(
        422,
        'The first payment month cannot be in the past. Enter what is owed now and the months that are left',
      );
    }
    if (monthIndex(body.startMonth) > nowMonth + maxFutureMonths) {
      throw new HttpError(
        422,
        `The first payment month can be at most ${maxFutureMonths} months ahead`,
      );
    }
    const loan = await inTransaction(pool, async (client) => {
      await checkAsset(client, body.debtAssetId);
      const categoryId = body.categoryId ?? (await defaultCategory(client));
      if (body.categoryId !== undefined) await checkCategory(client, categoryId);
      return selectLoan(client, await insertLoan(client, { ...body, categoryId }));
    });
    res.status(201).json({ loan });
  });

  router.patch('/:id', async (req, res) => {
    const loanId = parseId(req.params.id, 'loan');
    const body = updateBody.parse(req.body);
    const loan = await inTransaction(pool, async (client) => {
      const currentCategory = await lockLoanCategory(client, loanId);
      if (currentCategory === undefined) throw new HttpError(404, 'Loan not found');
      if (body.categoryId !== undefined && String(body.categoryId) !== currentCategory) {
        await checkCategory(client, body.categoryId);
      }
      await updateLoan(client, loanId, body);
      return selectLoan(client, loanId);
    });
    res.json({ loan });
  });

  // Removes the loan and its schedule. The entries it added stay, and so does the debt asset as it is.
  router.delete('/:id', async (req, res) => {
    const loanId = parseId(req.params.id, 'loan');
    if (!(await deleteLoan(pool, loanId))) throw new HttpError(404, 'Loan not found');
    res.status(204).end();
  });

  router.post('/generate', async (_req, res) => {
    res.json({ added: await addDueLoans(pool, today()) });
  });

  // The amounts the bank really charged for the latest month. Later months continue from the new balance.
  router.put('/:id/months/:month', async (req, res) => {
    const loanId = parseId(req.params.id, 'loan');
    const { month } = monthParam.parse({ month: req.params.month });
    const body = correctBody.parse(req.body);
    let photoKeys: string[] = [];
    const loan = await inTransaction(pool, async (client) => {
      const found = await lockLoanForCorrection(client, loanId);
      if (found === undefined) throw new HttpError(404, 'Loan not found');
      const runs = await selectLatestRuns(client, loanId);
      const latest = runs[0];
      if (latest === undefined || latest.month !== month) {
        throw new HttpError(
          latest === undefined ? 404 : 409,
          latest === undefined
            ? 'There is no month to correct yet'
            : `Only the latest month (${latest.month}) can be corrected`,
        );
      }
      const before = runs[1]?.balance_after ?? found.principal;
      if (body.principal > Number(before)) {
        throw new HttpError(422, 'The principal part cannot be more than what was owed');
      }
      if (latest.entry_id !== null && (await entryIsSplit(client, latest.entry_id))) {
        throw new HttpError(
          409,
          'This entry was split in the entry list. Undo the split to correct its amount',
        );
      }
      let entryId = latest.entry_id;
      if (entryId !== null) {
        if (body.interest === 0) {
          photoKeys = await deleteEntryRow(client, entryId);
          entryId = null;
        } else if (!(await setInterestAmount(client, entryId, body.interest))) {
          // The entry was turned into something else in the entry list: do not unlink it silently.
          throw new HttpError(
            409,
            'The interest entry of this month was changed in the entry list. Change it back to an expense to correct the month',
          );
        }
      } else if (body.interest > 0 && Number(latest.interest) === 0) {
        entryId = await insertCorrectionEntry(client, {
          month,
          paymentDay: found.payment_day,
          amount: body.interest,
          categoryId: found.category_id,
          memo: found.name,
        });
      }
      await correctRun(client, {
        loanId,
        month,
        interest: body.interest,
        principal: body.principal,
        before,
        entryId,
      });
      await moveDebtAsset(client, found.debt_asset_id, latest.principal_paid, body.principal);
      return selectLoan(client, loanId);
    });
    if (storage) await removeStoredFiles(storage, photoKeys);
    res.json({ loan });
  });

  return router;
}
