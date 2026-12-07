import type { Pool, PoolClient } from 'pg';

import { onlyRow } from '../data/rows.js';

// #448 The SQL of the savings routes, with explicit columns. savings.ts parses the input, applies the rules and builds
// the answer; every statement here is the one the handler used to run, unchanged. The interest comes from the SQL
// function savings_interest (numeric math).

type Db = Pool | PoolClient;

export type Row = {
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

export type DueAccount = {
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

export async function selectSavingsList(client: Db) {
  const { rows } = await client.query<Row>(
    `${savingsSql} ORDER BY (s.matured_on IS NOT NULL), s.id`,
  );
  return rows;
}

export async function selectSavingsRow(client: Db, savingsId: number) {
  const { rows } = await client.query<Row>(`${savingsSql} WHERE s.id = $1`, [savingsId]);
  return rows[0];
}

/** The goals that point at a cash asset. */
export async function selectGoalsOfAsset(client: Db, assetId: number) {
  const { rows } = await client.query<{ id: number; name: string }>(
    'SELECT id, name FROM savings_goals WHERE asset_id = $1 ORDER BY id',
    [assetId],
  );
  return rows;
}

/** The accounts that can add deposits now, locked. An account whose asset is gone, not a won cash asset, or without a balance adds nothing. */
export async function selectDueAccounts(client: PoolClient) {
  const { rows } = await client.query<DueAccount>(
    `SELECT s.id, s.name, s.monthly_amount::text, s.deposit_day, to_char(s.start_month, 'YYYY-MM-DD') AS start_month,
              s.term_months, s.annual_rate::text, s.interest_type, s.asset_id,
              to_char(s.matured_on, 'YYYY-MM-DD') AS matured_on
       FROM ledger_savings s JOIN portfolio_assets a ON a.id = s.asset_id
       WHERE s.matured_on IS NULL AND a.asset_type = 'cash' AND a.currency = 'KRW' AND a.value_krw IS NOT NULL
       ORDER BY s.id FOR UPDATE OF s`,
  );
  return rows;
}

/**
 * Counted after the row lock is held, as its own statement: a count inside the locking SELECT would use the snapshot
 * from before the wait, miss the deposits a simultaneous request just committed, and then add them again and fail on
 * the unique month (a 409, #490).
 */
export async function countDeposits(client: PoolClient, savingsId: number) {
  const { rows } = await client.query<{ deposits: number }>(
    'SELECT count(*)::int AS deposits FROM ledger_savings_runs WHERE savings_id = $1',
    [savingsId],
  );
  return onlyRow(rows).deposits;
}

export async function insertDepositEntry(
  client: PoolClient,
  entry: { date: string; amount: string; memo: string },
) {
  const { rows } = await client.query<{ id: number }>(
    `INSERT INTO ledger_entries (entry_date, kind, amount, category_id, memo)
           VALUES ($1, 'transfer', $2, NULL, $3) RETURNING id`,
    [entry.date, entry.amount, entry.memo],
  );
  return onlyRow(rows).id;
}

export async function insertDepositRun(
  client: PoolClient,
  run: { savingsId: number; month: string; amount: string; entryId: number },
) {
  await client.query(
    `INSERT INTO ledger_savings_runs (savings_id, month, amount, entry_id) VALUES ($1, $2::date, $3, $4)`,
    [run.savingsId, run.month, run.amount, run.entryId],
  );
}

/** The cash asset goes up by a deposit or by the interest at maturity. */
export async function raiseCashAsset(client: PoolClient, assetId: number, amount: string) {
  await client.query(
    `UPDATE portfolio_assets SET value_krw = value_krw + $2::bigint, updated_at = now() WHERE id = $1`,
    [assetId, amount],
  );
}

export async function selectMaturityInterest(
  client: PoolClient,
  account: {
    monthly_amount: string;
    annual_rate: string;
    term_months: number;
    interest_type: string;
  },
) {
  const { rows } = await client.query<{ interest: string }>(
    'SELECT savings_interest($1::numeric, $2::numeric, $3::int, $4)::text AS interest',
    [account.monthly_amount, account.annual_rate, account.term_months, account.interest_type],
  );
  return onlyRow(rows).interest;
}

export async function insertInterestIncome(
  client: PoolClient,
  income: { assetId: number; date: string; amount: string; memo: string },
) {
  await client.query(
    `INSERT INTO portfolio_income (asset_id, kind, received_on, currency, amount_krw, memo)
             VALUES ($1, 'interest', $2::date, 'KRW', $3, $4)`,
    [income.assetId, income.date, income.amount, income.memo],
  );
}

export async function markMatured(
  client: PoolClient,
  savingsId: number,
  maturedOn: string,
  interest: string,
) {
  await client.query(
    'UPDATE ledger_savings SET matured_on = $2::date, interest_paid = $3, updated_at = now() WHERE id = $1',
    [savingsId, maturedOn, interest],
  );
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

export type NewSavings = {
  name: string;
  monthlyAmount: number;
  depositDay: number;
  startMonth: string;
  termMonths: number;
  annualRate: string;
  interestType: string;
  assetId: number;
};

export async function insertSavings(client: PoolClient, savings: NewSavings) {
  const { rows } = await client.query<{ id: number }>(
    `INSERT INTO ledger_savings
           (name, monthly_amount, deposit_day, start_month, term_months, annual_rate, interest_type, asset_id)
         VALUES ($1, $2, $3, $4::date, $5, $6, $7, $8) RETURNING id`,
    [
      savings.name,
      savings.monthlyAmount,
      savings.depositDay,
      `${savings.startMonth}-01`,
      savings.termMonths,
      savings.annualRate,
      savings.interestType,
      savings.assetId,
    ],
  );
  return onlyRow(rows).id;
}

/** False when there is no such account. */
export async function updateSavings(
  client: PoolClient,
  savingsId: number,
  changes: { name?: string | undefined; depositDay?: number | undefined },
) {
  const { rowCount } = await client.query(
    `UPDATE ledger_savings SET name = coalesce($2, name), deposit_day = coalesce($3, deposit_day),
           updated_at = now() WHERE id = $1`,
    [savingsId, changes.name ?? null, changes.depositDay ?? null],
  );
  return rowCount !== 0;
}

export async function deleteSavings(pool: Pool, savingsId: number) {
  const { rowCount } = await pool.query('DELETE FROM ledger_savings WHERE id = $1', [savingsId]);
  return rowCount !== 0;
}
