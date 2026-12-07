import type { Pool, PoolClient } from 'pg';

import { onlyRow } from '../data/rows.js';

// #448 The SQL of the fixed-costs routes, with explicit columns. fixed-costs.ts parses the input, applies the rules and
// builds the answer; every statement here is the one the handler used to run, unchanged.

type Db = Pool | PoolClient;

export type ItemRow = {
  id: number;
  name: string;
  category_id: number;
  category_name: string;
  category_hidden: boolean;
  amount: string;
  variable: boolean;
  day_of_month: number;
  start_month: string;
  active: boolean;
  entry_id: number | null;
  entry_date: string | null;
  entry_amount: string | null;
  confirmed: boolean | null;
};

export type DueRow = {
  id: number;
  name: string;
  category_id: number;
  amount: string;
  variable: boolean;
  month: string;
  entry_date: string;
};

const itemSql = `
  SELECT f.id, f.name, f.category_id, c.name AS category_name, c.hidden AS category_hidden,
         f.amount::text, f.variable,
         f.day_of_month, to_char(f.start_month, 'YYYY-MM') AS start_month, f.active,
         r.entry_id, e.entry_date, e.amount::text AS entry_amount, r.confirmed
  FROM ledger_fixed_costs f
  JOIN ledger_categories c ON c.id = f.category_id
  LEFT JOIN ledger_fixed_cost_runs r ON r.fixed_cost_id = f.id AND r.month = $1::date
  LEFT JOIN ledger_entries e ON e.id = r.entry_id`;

// Due months of active items, oldest first, that have no run yet. An entry is due on its day, or the month's last
// day when the day is past the end, once that date is today or earlier.
const dueSql = `
  WITH months AS (
    SELECT f.id, f.name, f.category_id, f.amount, f.variable, m::date AS month,
           (m::date + (least(f.day_of_month,
                             extract(day FROM m + interval '1 month' - interval '1 day')::int) - 1)) AS entry_date
    FROM ledger_fixed_costs f
    JOIN ledger_categories c ON c.id = f.category_id
    -- timestamp, not timestamptz: the session time zone must not move a month.
    CROSS JOIN LATERAL generate_series(
      f.start_month::timestamp, date_trunc('month', $1::date::timestamp), interval '1 month'
    ) AS m
    WHERE f.active AND NOT c.hidden
  )
  SELECT id, name, category_id, amount::text, variable, month, entry_date
  FROM months
  WHERE entry_date <= $1::date
    AND NOT EXISTS (
      SELECT 1 FROM ledger_fixed_cost_runs r WHERE r.fixed_cost_id = months.id AND r.month = months.month
    )
  ORDER BY month, id`;

export async function selectItems(client: Db, firstOfMonth: string) {
  const { rows } = await client.query<ItemRow>(
    `${itemSql} ORDER BY f.active DESC, f.day_of_month, f.id`,
    [firstOfMonth],
  );
  return rows;
}

export async function selectItem(client: Db, id: number, firstOfMonth: string) {
  const { rows } = await client.query<ItemRow>(`${itemSql} WHERE f.id = $2`, [firstOfMonth, id]);
  return rows[0];
}

/** The month's expense entries: those added by fixed costs, and all other spending. */
export async function selectMonthTotals(client: Db, firstOfMonth: string) {
  const { rows } = await client.query<{ fixed: string; other: string }>(
    `SELECT coalesce(sum(e.amount) FILTER (WHERE r.entry_id IS NOT NULL), 0)::text AS fixed,
                coalesce(sum(e.amount) FILTER (WHERE r.entry_id IS NULL), 0)::text AS other
         FROM ledger_entries e
         LEFT JOIN ledger_fixed_cost_runs r ON r.entry_id = e.id
         WHERE e.kind = 'expense'
           AND e.entry_date >= $1::date AND e.entry_date < ($1::date + interval '1 month')`,
    [firstOfMonth],
  );
  return onlyRow(rows);
}

export async function selectDue(client: PoolClient, today: string) {
  const { rows } = await client.query<DueRow>(dueSql, [today]);
  return rows;
}

/** Another request adding the same month waits on the key and then gets false: no month is added twice. */
export async function insertRun(client: PoolClient, due: DueRow) {
  const run = await client.query(
    `INSERT INTO ledger_fixed_cost_runs (fixed_cost_id, month, confirmed) VALUES ($1, $2, $3)
       ON CONFLICT DO NOTHING`,
    [due.id, due.month, !due.variable],
  );
  return run.rowCount !== 0;
}

/** A variable item starts from its last confirmed entry that still exists. */
export async function selectLastConfirmedAmount(
  client: PoolClient,
  fixedCostId: number,
  month: string,
) {
  const { rows } = await client.query<{ amount: string }>(
    `SELECT e.amount::text FROM ledger_fixed_cost_runs r JOIN ledger_entries e ON e.id = r.entry_id
           WHERE r.fixed_cost_id = $1 AND r.confirmed AND r.month < $2 AND e.kind = 'expense'
           ORDER BY r.month DESC LIMIT 1`,
    [fixedCostId, month],
  );
  return rows[0]?.amount;
}

export async function insertExpenseEntry(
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

export async function linkRunEntry(
  client: PoolClient,
  fixedCostId: number,
  month: string,
  entryId: number,
) {
  await client.query(
    'UPDATE ledger_fixed_cost_runs SET entry_id = $3 WHERE fixed_cost_id = $1 AND month = $2',
    [fixedCostId, month, entryId],
  );
}

/** FOR SHARE: the category cannot be hidden or change kind until the write commits. */
export async function selectCategoryFlags(client: PoolClient, categoryId: number) {
  const { rows } = await client.query<{ kind: string; hidden: boolean }>(
    'SELECT kind, hidden FROM ledger_categories WHERE id = $1 FOR SHARE',
    [categoryId],
  );
  return rows[0];
}

export type NewFixedCost = {
  name: string;
  categoryId: number;
  amount: number;
  variable: boolean;
  dayOfMonth: number;
  startMonth: string;
};

export async function insertFixedCost(client: PoolClient, item: NewFixedCost) {
  const { rows } = await client.query<{ id: number }>(
    `INSERT INTO ledger_fixed_costs (name, category_id, amount, variable, day_of_month, start_month)
           VALUES ($1, $2, $3, $4, $5, $6::date) RETURNING id`,
    [
      item.name,
      item.categoryId,
      item.amount,
      item.variable,
      item.dayOfMonth,
      `${item.startMonth}-01`,
    ],
  );
  return onlyRow(rows).id;
}

/** Locks the item and returns its category id as text, or undefined when there is no such item. */
export async function lockItemCategory(client: PoolClient, id: number) {
  const { rows } = await client.query<{ category_id: string }>(
    'SELECT category_id::text FROM ledger_fixed_costs WHERE id = $1 FOR UPDATE',
    [id],
  );
  return rows[0]?.category_id;
}

export type FixedCostChanges = {
  name?: string | undefined;
  categoryId?: number | undefined;
  amount?: number | undefined;
  variable?: boolean | undefined;
  dayOfMonth?: number | undefined;
  active?: boolean | undefined;
};

export async function updateFixedCost(
  client: PoolClient,
  id: number,
  changes: FixedCostChanges,
  firstOfThisMonth: string,
) {
  await client.query(
    `UPDATE ledger_fixed_costs SET
           name = coalesce($2, name),
           category_id = coalesce($3, category_id),
           amount = coalesce($4, amount),
           variable = coalesce($5, variable),
           day_of_month = coalesce($6, day_of_month),
           -- Started again: from this month on, so the months it was stopped are not added afterwards.
           start_month = CASE WHEN $7 AND NOT active THEN greatest(start_month, $8::date) ELSE start_month END,
           active = coalesce($7, active),
           updated_at = now()
         WHERE id = $1`,
    [
      id,
      changes.name ?? null,
      changes.categoryId ?? null,
      changes.amount ?? null,
      changes.variable ?? null,
      changes.dayOfMonth ?? null,
      changes.active ?? null,
      firstOfThisMonth,
    ],
  );
}

/** The entry a month's run points at, locked. Undefined when there is no run or it has no entry. */
export async function lockRunEntryId(client: PoolClient, id: number, firstOfMonth: string) {
  const { rows } = await client.query<{ entry_id: number | null }>(
    `SELECT entry_id FROM ledger_fixed_cost_runs
         WHERE fixed_cost_id = $1 AND month = $2::date FOR UPDATE`,
    [id, firstOfMonth],
  );
  return rows[0]?.entry_id;
}

/** A payment split in the entry list has parts that add up to its amount (#292). */
export async function entryIsSplit(client: PoolClient, entryId: number) {
  const split = await client.query(
    'SELECT 1 FROM ledger_entry_splits WHERE entry_id = $1 LIMIT 1',
    [entryId],
  );
  return Boolean(split.rowCount);
}

/** False when the entry was changed to income in the entry list: it is no longer this fixed cost's expense. */
export async function setEntryAmount(client: PoolClient, entryId: number, amount: number) {
  const changed = await client.query(
    `UPDATE ledger_entries SET amount = $2, updated_at = now() WHERE id = $1 AND kind = 'expense'`,
    [entryId, amount],
  );
  return changed.rowCount !== 0;
}

export async function confirmRun(client: PoolClient, id: number, firstOfMonth: string) {
  await client.query(
    'UPDATE ledger_fixed_cost_runs SET confirmed = true WHERE fixed_cost_id = $1 AND month = $2::date',
    [id, firstOfMonth],
  );
}
