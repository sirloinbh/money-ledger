import { Router } from 'express';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod/v4';

import { MAX_WON, MAX_WON_TEXT, RATE_PATTERN } from '../contract.js';
import { onlyRow } from '../data/rows.js';
import { inTransaction } from '../db.js';
import { won } from '../money.js';
import { HttpError, parseId } from '../standard/http.js';
import { monthField } from './month.js';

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

type LoanRow = {
  id: number;
  name: string;
  principal: string;
  annual_rate: string;
  repayment: string;
  term_months: number;
  payment_day: number;
  start_month: string;
  debt_asset_id: number | null;
  debt_asset_name: string | null;
  category_id: number;
  category_name: string;
  category_hidden: boolean;
};
type RunRow = {
  month: string;
  interest: string;
  principal_paid: string;
  balance_after: string;
  entry_id: number | null;
  adjusted: boolean;
};
type PlanRow = {
  i: number;
  month: string;
  entry_date: string;
  interest: string;
  principal: string;
  balance_after: string;
};

/**
 * The next `rows` payments of a loan from `balance`, with `remaining` months left (this one included), the first one
 * in `firstMonth` (YYYY-MM-DD, the 1st). One recursive query on the SQL function loan_installment, so every number is
 * numeric math done by PostgreSQL.
 */
const planSql = `
  WITH RECURSIVE s AS (
    SELECT 1 AS i, $1::numeric AS owed, x.interest, x.principal
    FROM loan_installment($1::numeric, $2::numeric, $3, $4::int) x
    UNION ALL
    SELECT s.i + 1, s.owed - s.principal, x.interest, x.principal
    FROM s, LATERAL loan_installment(s.owed - s.principal, $2::numeric, $3, $4::int - s.i) x
    WHERE s.i < least($4::int, $7::int)
  )
  SELECT s.i, to_char(m.month, 'YYYY-MM') AS month,
         (m.month + (least($6::int, extract(day FROM m.month + interval '1 month' - interval '1 day')::int) - 1))::text
           AS entry_date,
         s.interest::text, s.principal::text, (s.owed - s.principal)::text AS balance_after
  FROM s
  CROSS JOIN LATERAL (SELECT ($5::date + make_interval(months => s.i - 1))::date AS month) m
  ORDER BY s.i`;

const plan = (
  client: Pool | PoolClient,
  loan: { annual_rate: string; repayment: string; payment_day: number },
  balance: string,
  remaining: number,
  firstMonth: string,
  rows: number,
) =>
  client.query<PlanRow>(planSql, [
    balance,
    loan.annual_rate,
    loan.repayment,
    remaining,
    firstMonth,
    loan.payment_day,
    rows,
  ]);

/** Months handled so far and what is owed now. Months are consecutive from the start month. */
async function stateOf(client: Pool | PoolClient, loanId: number, principal: string) {
  const { rows } = await client.query<{ n: number; balance: string | null }>(
    `SELECT count(*)::int AS n,
            (SELECT balance_after::text FROM ledger_loan_runs WHERE loan_id = $1 ORDER BY month DESC LIMIT 1) AS balance
     FROM ledger_loan_runs WHERE loan_id = $1`,
    [loanId],
  );
  return { done: onlyRow(rows).n, balance: onlyRow(rows).balance ?? principal };
}

const addMonths = (first: string, count: number) => {
  const index = monthIndex(first) - 1 + count;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}-01`;
};

const loanSql = `
  SELECT l.id, l.name, l.principal::text, l.annual_rate::text, l.repayment, l.term_months, l.payment_day,
         to_char(l.start_month, 'YYYY-MM-DD') AS start_month, l.debt_asset_id, a.name AS debt_asset_name,
         l.category_id, c.name AS category_name, c.hidden AS category_hidden
  FROM ledger_loans l
  JOIN ledger_categories c ON c.id = l.category_id
  LEFT JOIN portfolio_assets a ON a.id = l.debt_asset_id`;

/** Adds every due month of every loan in one transaction (the app on open and the daily job). Returns how many. */
export const addDueLoans = (pool: Pool, today: string) =>
  inTransaction(pool, async (client) => {
    // A loan whose category is hidden or whose debt asset is gone, not a won debt, or has no balance adds nothing.
    const loans = await client.query<LoanRow>(
      `${loanSql}
       WHERE NOT c.hidden AND a.asset_type = 'debt' AND a.currency = 'KRW' AND a.value_krw IS NOT NULL
       ORDER BY l.id FOR UPDATE OF l`,
    );
    let added = 0;
    for (const loan of loans.rows) {
      let { done, balance } = await stateOf(client, loan.id, loan.principal);
      while (done < loan.term_months) {
        const first = addMonths(loan.start_month, done);
        const next = onlyRow(
          (await plan(client, loan, balance, loan.term_months - done, first, 1)).rows,
        );
        if (next.entry_date > today) break;
        let entryId: number | null = null;
        if (next.interest !== '0') {
          const entry = await client.query<{ id: number }>(
            `INSERT INTO ledger_entries (entry_date, kind, amount, category_id, memo)
             VALUES ($1, 'expense', $2, $3, $4) RETURNING id`,
            [next.entry_date, next.interest, loan.category_id, loan.name],
          );
          entryId = onlyRow(entry.rows).id;
        }
        await client.query(
          `INSERT INTO ledger_loan_runs (loan_id, month, interest, principal_paid, balance_after, entry_id)
           VALUES ($1, $2::date, $3, $4, $5, $6)`,
          [loan.id, first, next.interest, next.principal, next.balance_after, entryId],
        );
        await client.query(
          `UPDATE portfolio_assets SET value_krw = greatest(0, value_krw - $2::bigint), updated_at = now()
           WHERE id = $1`,
          [loan.debt_asset_id, next.principal],
        );
        balance = next.balance_after;
        done += 1;
        added += 1;
      }
    }
    return added;
  });

/** The default category for interest, or the first visible expense category when it was renamed away. */
async function defaultCategory(client: PoolClient) {
  const { rows } = await client.query<{ id: number }>(
    `SELECT id FROM ledger_categories
     WHERE kind = 'expense' AND NOT hidden
     ORDER BY (name = U&'\\B300\\CD9C\\C774\\C790') DESC, id LIMIT 1`,
  );
  if (rows.length === 0) throw new HttpError(422, 'Create an expense category first');
  return onlyRow(rows).id;
}

async function checkCategory(client: PoolClient, categoryId: number) {
  const { rows } = await client.query<{ kind: string; hidden: boolean }>(
    'SELECT kind, hidden FROM ledger_categories WHERE id = $1 FOR SHARE',
    [categoryId],
  );
  if (rows[0]?.kind !== 'expense') throw new HttpError(422, 'Choose an expense category');
  if (rows[0].hidden) throw new HttpError(422, 'Choose a category that is not hidden');
}

/** The debt asset must be a won debt that holds a balance. FOR SHARE: it cannot change type until the write commits. */
async function checkAsset(client: PoolClient, assetId: number) {
  const { rows } = await client.query<{
    asset_type: string;
    currency: string;
    value_krw: string | null;
  }>('SELECT asset_type, currency, value_krw::text FROM portfolio_assets WHERE id = $1 FOR SHARE', [
    assetId,
  ]);
  if (rows.length === 0) throw new HttpError(422, 'Choose a debt asset');
  if (onlyRow(rows).asset_type !== 'debt') throw new HttpError(422, 'Choose an asset of type debt');
  if (onlyRow(rows).currency !== 'KRW' || onlyRow(rows).value_krw === null) {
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
  const runs = await client.query<RunRow>(
    `SELECT to_char(month, 'YYYY-MM') AS month, interest::text, principal_paid::text, balance_after::text,
            entry_id, adjusted
     FROM ledger_loan_runs WHERE loan_id = $1 ORDER BY month`,
    [loan.id],
  );
  const done = runs.rowCount ?? 0;
  const balance = runs.rows.at(-1)?.balance_after ?? loan.principal;
  const left = loan.term_months - done;
  const schedule =
    left > 0
      ? (
          await plan(
            client,
            loan,
            balance,
            left,
            addMonths(loan.start_month, done),
            loan.term_months,
          )
        ).rows.map((row) => ({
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
    paid: runs.rows.map(toRun),
    schedule,
  };
}

const selectLoan = async (client: Pool | PoolClient, loanId: number) => {
  const { rows } = await client.query<LoanRow>(`${loanSql} WHERE l.id = $1`, [loanId]);
  if (rows.length === 0) throw new HttpError(404, 'Loan not found');
  return describe(client, onlyRow(rows));
};

export function loansRouter(pool: Pool, { today }: { today: () => string }) {
  const router = Router();

  router.get('/', async (_req, res) => {
    const { rows } = await pool.query<LoanRow>(`${loanSql} ORDER BY l.id`);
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
      const created = await client.query<{ id: number }>(
        `INSERT INTO ledger_loans
           (name, principal, annual_rate, repayment, term_months, payment_day, start_month, debt_asset_id, category_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7::date, $8, $9) RETURNING id`,
        [
          body.name,
          body.principal,
          body.annualRate,
          body.repayment,
          body.termMonths,
          body.paymentDay,
          `${body.startMonth}-01`,
          body.debtAssetId,
          categoryId,
        ],
      );
      return selectLoan(client, onlyRow(created.rows).id);
    });
    res.status(201).json({ loan });
  });

  router.patch('/:id', async (req, res) => {
    const loanId = parseId(req.params.id, 'loan');
    const body = updateBody.parse(req.body);
    const loan = await inTransaction(pool, async (client) => {
      const current = await client.query<{ category_id: string }>(
        'SELECT category_id::text FROM ledger_loans WHERE id = $1 FOR UPDATE',
        [loanId],
      );
      if (current.rowCount === 0) throw new HttpError(404, 'Loan not found');
      if (
        body.categoryId !== undefined &&
        String(body.categoryId) !== onlyRow(current.rows).category_id
      ) {
        await checkCategory(client, body.categoryId);
      }
      await client.query(
        `UPDATE ledger_loans SET
           name = coalesce($2, name),
           annual_rate = coalesce($3::numeric, annual_rate),
           payment_day = coalesce($4, payment_day),
           category_id = coalesce($5, category_id),
           updated_at = now()
         WHERE id = $1`,
        [
          loanId,
          body.name ?? null,
          body.annualRate ?? null,
          body.paymentDay ?? null,
          body.categoryId ?? null,
        ],
      );
      return selectLoan(client, loanId);
    });
    res.json({ loan });
  });

  // Removes the loan and its schedule. The entries it added stay, and so does the debt asset as it is.
  router.delete('/:id', async (req, res) => {
    const loanId = parseId(req.params.id, 'loan');
    const { rowCount } = await pool.query('DELETE FROM ledger_loans WHERE id = $1', [loanId]);
    if (rowCount === 0) throw new HttpError(404, 'Loan not found');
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
    const loan = await inTransaction(pool, async (client) => {
      const found = await client.query<{
        principal: string;
        debt_asset_id: number | null;
        category_id: number;
        name: string;
        payment_day: number;
      }>(
        'SELECT principal::text, debt_asset_id, category_id, name, payment_day FROM ledger_loans WHERE id = $1 FOR UPDATE',
        [loanId],
      );
      if (found.rowCount === 0) throw new HttpError(404, 'Loan not found');
      const runs = await client.query<{
        month: string;
        interest: string;
        principal_paid: string;
        balance_after: string;
        entry_id: number | null;
        entry_date: string | null;
      }>(
        `SELECT to_char(r.month, 'YYYY-MM') AS month, r.interest::text, r.principal_paid::text, r.balance_after::text, r.entry_id,
                e.entry_date::text
         FROM ledger_loan_runs r LEFT JOIN ledger_entries e ON e.id = r.entry_id
         WHERE r.loan_id = $1 ORDER BY r.month DESC LIMIT 2`,
        [loanId],
      );
      const latest = runs.rows[0];
      if (latest === undefined || latest.month !== month) {
        throw new HttpError(
          latest === undefined ? 404 : 409,
          latest === undefined
            ? 'There is no month to correct yet'
            : `Only the latest month (${latest.month}) can be corrected`,
        );
      }
      const before = runs.rows[1]?.balance_after ?? onlyRow(found.rows).principal;
      if (body.principal > Number(before)) {
        throw new HttpError(422, 'The principal part cannot be more than what was owed');
      }
      if (latest.entry_id !== null) {
        const split = await client.query(
          'SELECT 1 FROM ledger_entry_splits WHERE entry_id = $1 LIMIT 1',
          [latest.entry_id],
        );
        if (split.rowCount) {
          throw new HttpError(
            409,
            'This entry was split in the entry list. Undo the split to correct its amount',
          );
        }
      }
      let entryId = latest.entry_id;
      if (entryId !== null) {
        if (body.interest === 0) {
          await client.query('DELETE FROM ledger_entries WHERE id = $1', [entryId]);
          entryId = null;
        } else {
          const changed = await client.query(
            `UPDATE ledger_entries SET amount = $2, updated_at = now() WHERE id = $1 AND kind = 'expense'`,
            [entryId, body.interest],
          );
          if (changed.rowCount === 0) {
            // The entry was turned into something else in the entry list: do not unlink it silently.
            throw new HttpError(
              409,
              'The interest entry of this month was changed in the entry list. Change it back to an expense to correct the month',
            );
          }
        }
      } else if (body.interest > 0 && Number(latest.interest) === 0) {
        // #418 The month had no interest entry (the scheduled interest was 0): the real interest needs one.
        const created = await client.query<{ id: number }>(
          `INSERT INTO ledger_entries (entry_date, kind, amount, category_id, memo)
           VALUES (($1::date + (least($2::int, extract(day FROM $1::date + interval '1 month' - interval '1 day')::int) - 1)),
                   'expense', $3, $4, $5) RETURNING id`,
          [
            `${month}-01`,
            onlyRow(found.rows).payment_day,
            body.interest,
            onlyRow(found.rows).category_id,
            onlyRow(found.rows).name,
          ],
        );
        entryId = onlyRow(created.rows).id;
      }
      await client.query(
        `UPDATE ledger_loan_runs
         SET interest = $3, principal_paid = $4, balance_after = $5::bigint - $4, entry_id = $6, adjusted = true
         WHERE loan_id = $1 AND month = $2::date`,
        [loanId, `${month}-01`, body.interest, body.principal, before, entryId],
      );
      // The debt asset follows the difference in the principal part.
      await client.query(
        `UPDATE portfolio_assets SET value_krw = greatest(0, value_krw + $2::bigint - $3::bigint), updated_at = now()
         WHERE id = $1 AND asset_type = 'debt' AND value_krw IS NOT NULL`,
        [onlyRow(found.rows).debt_asset_id, latest.principal_paid, body.principal],
      );
      return selectLoan(client, loanId);
    });
    res.json({ loan });
  });

  return router;
}
