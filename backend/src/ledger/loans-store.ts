import type { Pool, PoolClient } from 'pg';

import { onlyRow } from '../data/rows.js';

// #448 The SQL of the loans routes, with explicit columns. loans.ts parses the input, applies the rules and builds the
// answer; every statement here is the one the handler used to run, unchanged. The amounts come from the SQL function
// loan_installment (numeric math), never from JavaScript floating point.

type Db = Pool | PoolClient;

export type LoanRow = {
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
export type RunRow = {
  month: string;
  interest: string;
  principal_paid: string;
  balance_after: string;
  entry_id: number | null;
  adjusted: boolean;
};
export type PlanRow = {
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

export async function selectPlan(
  client: Db,
  loan: { annual_rate: string; repayment: string; payment_day: number },
  balance: string,
  remaining: number,
  firstMonth: string,
  rows: number,
) {
  const result = await client.query<PlanRow>(planSql, [
    balance,
    loan.annual_rate,
    loan.repayment,
    remaining,
    firstMonth,
    loan.payment_day,
    rows,
  ]);
  return result.rows;
}

/** Months handled so far and the balance after the latest one (null before the first). */
export async function selectRunState(client: Db, loanId: number) {
  const { rows } = await client.query<{ n: number; balance: string | null }>(
    `SELECT count(*)::int AS n,
            (SELECT balance_after::text FROM ledger_loan_runs WHERE loan_id = $1 ORDER BY month DESC LIMIT 1) AS balance
     FROM ledger_loan_runs WHERE loan_id = $1`,
    [loanId],
  );
  return onlyRow(rows);
}

const loanSql = `
  SELECT l.id, l.name, l.principal::text, l.annual_rate::text, l.repayment, l.term_months, l.payment_day,
         to_char(l.start_month, 'YYYY-MM-DD') AS start_month, l.debt_asset_id, a.name AS debt_asset_name,
         l.category_id, c.name AS category_name, c.hidden AS category_hidden
  FROM ledger_loans l
  JOIN ledger_categories c ON c.id = l.category_id
  LEFT JOIN portfolio_assets a ON a.id = l.debt_asset_id`;

export async function selectLoans(client: Db) {
  const { rows } = await client.query<LoanRow>(`${loanSql} ORDER BY l.id`);
  return rows;
}

export async function selectLoanRow(client: Db, loanId: number) {
  const { rows } = await client.query<LoanRow>(`${loanSql} WHERE l.id = $1`, [loanId]);
  return rows[0];
}

/** The loans that can add months now, locked. A hidden category, or a debt asset that is gone, not a won debt or without a balance, adds nothing. */
export async function selectDueLoans(client: PoolClient) {
  const { rows } = await client.query<LoanRow>(
    `${loanSql}
       WHERE NOT c.hidden AND a.asset_type = 'debt' AND a.currency = 'KRW' AND a.value_krw IS NOT NULL
       ORDER BY l.id FOR UPDATE OF l`,
  );
  return rows;
}

export async function selectRuns(client: Db, loanId: number) {
  const { rows } = await client.query<RunRow>(
    `SELECT to_char(month, 'YYYY-MM') AS month, interest::text, principal_paid::text, balance_after::text,
            entry_id, adjusted
     FROM ledger_loan_runs WHERE loan_id = $1 ORDER BY month`,
    [loanId],
  );
  return rows;
}

export async function insertInterestEntry(
  client: PoolClient,
  entry: { date: string; amount: string; categoryId: number; memo: string },
) {
  const { rows } = await client.query<{ id: number }>(
    `INSERT INTO ledger_entries (entry_date, kind, amount, category_id, memo)
             VALUES ($1, 'expense', $2, $3, $4) RETURNING id`,
    [entry.date, entry.amount, entry.categoryId, entry.memo],
  );
  return onlyRow(rows).id;
}

export async function insertRun(
  client: PoolClient,
  run: {
    loanId: number;
    month: string;
    interest: string;
    principal: string;
    balanceAfter: string;
    entryId: number | null;
  },
) {
  await client.query(
    `INSERT INTO ledger_loan_runs (loan_id, month, interest, principal_paid, balance_after, entry_id)
           VALUES ($1, $2::date, $3, $4, $5, $6)`,
    [run.loanId, run.month, run.interest, run.principal, run.balanceAfter, run.entryId],
  );
}

/** The debt asset goes down by the principal part that was paid. */
export async function lowerDebtAsset(
  client: PoolClient,
  assetId: number | null,
  principal: string,
) {
  await client.query(
    `UPDATE portfolio_assets SET value_krw = greatest(0, value_krw - $2::bigint), updated_at = now()
           WHERE id = $1`,
    [assetId, principal],
  );
}

/** The id of the default category for interest, or the first visible expense category when it was renamed away. */
export async function selectDefaultCategoryId(client: PoolClient) {
  const { rows } = await client.query<{ id: number }>(
    `SELECT id FROM ledger_categories
     WHERE kind = 'expense' AND NOT hidden
     ORDER BY (name = U&'\\B300\\CD9C\\C774\\C790') DESC, id LIMIT 1`,
  );
  return rows[0]?.id;
}

/** FOR SHARE: the category cannot change until the write commits. */
export async function selectCategoryFlags(client: PoolClient, categoryId: number) {
  const { rows } = await client.query<{ kind: string; hidden: boolean }>(
    'SELECT kind, hidden FROM ledger_categories WHERE id = $1 FOR SHARE',
    [categoryId],
  );
  return rows[0];
}

/** FOR SHARE: the asset cannot change type until the write commits. */
export async function selectAssetFlags(client: PoolClient, assetId: number) {
  const { rows } = await client.query<{
    asset_type: string;
    currency: string;
    value_krw: string | null;
  }>('SELECT asset_type, currency, value_krw::text FROM portfolio_assets WHERE id = $1 FOR SHARE', [
    assetId,
  ]);
  return rows[0];
}

export type NewLoan = {
  name: string;
  principal: number;
  annualRate: string;
  repayment: string;
  termMonths: number;
  paymentDay: number;
  startMonth: string;
  debtAssetId: number;
  categoryId: number;
};

export async function insertLoan(client: PoolClient, loan: NewLoan) {
  const { rows } = await client.query<{ id: number }>(
    `INSERT INTO ledger_loans
           (name, principal, annual_rate, repayment, term_months, payment_day, start_month, debt_asset_id, category_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7::date, $8, $9) RETURNING id`,
    [
      loan.name,
      loan.principal,
      loan.annualRate,
      loan.repayment,
      loan.termMonths,
      loan.paymentDay,
      `${loan.startMonth}-01`,
      loan.debtAssetId,
      loan.categoryId,
    ],
  );
  return onlyRow(rows).id;
}

/** Locks the loan and returns its category id as text, or undefined when there is no such loan. */
export async function lockLoanCategory(client: PoolClient, loanId: number) {
  const { rows } = await client.query<{ category_id: string }>(
    'SELECT category_id::text FROM ledger_loans WHERE id = $1 FOR UPDATE',
    [loanId],
  );
  return rows[0]?.category_id;
}

export type LoanChanges = {
  name?: string | undefined;
  annualRate?: string | undefined;
  paymentDay?: number | undefined;
  categoryId?: number | undefined;
};

export async function updateLoan(client: PoolClient, loanId: number, changes: LoanChanges) {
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
      changes.name ?? null,
      changes.annualRate ?? null,
      changes.paymentDay ?? null,
      changes.categoryId ?? null,
    ],
  );
}

export async function deleteLoan(pool: Pool, loanId: number) {
  const { rowCount } = await pool.query('DELETE FROM ledger_loans WHERE id = $1', [loanId]);
  return rowCount !== 0;
}

export type LockedLoan = {
  principal: string;
  debt_asset_id: number | null;
  category_id: number;
  name: string;
  payment_day: number;
};

export async function lockLoanForCorrection(client: PoolClient, loanId: number) {
  const { rows } = await client.query<LockedLoan>(
    'SELECT principal::text, debt_asset_id, category_id, name, payment_day FROM ledger_loans WHERE id = $1 FOR UPDATE',
    [loanId],
  );
  return rows[0];
}

export type LatestRun = {
  month: string;
  interest: string;
  principal_paid: string;
  balance_after: string;
  entry_id: number | null;
  entry_date: string | null;
};

/** The latest two months, newest first. */
export async function selectLatestRuns(client: PoolClient, loanId: number) {
  const { rows } = await client.query<LatestRun>(
    `SELECT to_char(r.month, 'YYYY-MM') AS month, r.interest::text, r.principal_paid::text, r.balance_after::text, r.entry_id,
                e.entry_date::text
         FROM ledger_loan_runs r LEFT JOIN ledger_entries e ON e.id = r.entry_id
         WHERE r.loan_id = $1 ORDER BY r.month DESC LIMIT 2`,
    [loanId],
  );
  return rows;
}

export async function entryIsSplit(client: PoolClient, entryId: number) {
  const split = await client.query(
    'SELECT 1 FROM ledger_entry_splits WHERE entry_id = $1 LIMIT 1',
    [entryId],
  );
  return Boolean(split.rowCount);
}

export async function deleteEntry(client: PoolClient, entryId: number) {
  await client.query('DELETE FROM ledger_entries WHERE id = $1', [entryId]);
}

/** Sets the amount of an interest entry. False when the entry is no longer an expense. */
export async function setInterestAmount(client: PoolClient, entryId: number, amount: number) {
  const changed = await client.query(
    `UPDATE ledger_entries SET amount = $2, updated_at = now() WHERE id = $1 AND kind = 'expense'`,
    [entryId, amount],
  );
  return changed.rowCount !== 0;
}

/** #418 The month had no interest entry (the scheduled interest was 0): the real interest needs one. */
export async function insertCorrectionEntry(
  client: PoolClient,
  entry: { month: string; paymentDay: number; amount: number; categoryId: number; memo: string },
) {
  const { rows } = await client.query<{ id: number }>(
    `INSERT INTO ledger_entries (entry_date, kind, amount, category_id, memo)
           VALUES (($1::date + (least($2::int, extract(day FROM $1::date + interval '1 month' - interval '1 day')::int) - 1)),
                   'expense', $3, $4, $5) RETURNING id`,
    [`${entry.month}-01`, entry.paymentDay, entry.amount, entry.categoryId, entry.memo],
  );
  return onlyRow(rows).id;
}

export async function correctRun(
  client: PoolClient,
  run: {
    loanId: number;
    month: string;
    interest: number;
    principal: number;
    before: string;
    entryId: number | null;
  },
) {
  await client.query(
    `UPDATE ledger_loan_runs
         SET interest = $3, principal_paid = $4, balance_after = $5::bigint - $4, entry_id = $6, adjusted = true
         WHERE loan_id = $1 AND month = $2::date`,
    [run.loanId, `${run.month}-01`, run.interest, run.principal, run.before, run.entryId],
  );
}

/** The debt asset follows the difference in the principal part. */
export async function moveDebtAsset(
  client: PoolClient,
  assetId: number | null,
  oldPrincipal: string,
  newPrincipal: number,
) {
  await client.query(
    `UPDATE portfolio_assets SET value_krw = greatest(0, value_krw + $2::bigint - $3::bigint), updated_at = now()
         WHERE id = $1 AND asset_type = 'debt' AND value_krw IS NOT NULL`,
    [assetId, oldPrincipal, newPrincipal],
  );
}
