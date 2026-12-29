import type { Pool, PoolClient } from 'pg';

import { onlyRow } from '../data/rows.js';
import { inTransaction } from '../db.js';
import { ruleCategorySql } from './rules.js';
import { loadHistory, suggester } from './suggestions.js';

// #448 The SQL of the entries routes, with explicit columns. The handlers in entries.ts parse the input, decide what
// to answer and call these; every statement here is the one the handler used to run, unchanged.

export type Row = {
  id: number;
  entry_date: string;
  kind: 'income' | 'expense' | 'transfer';
  amount: string;
  category_id: number | null;
  category_name: string | null;
  merchant: string;
  memo: string;
  payment_method: 'credit_card' | 'debit_card' | 'cash' | null;
};

/** The fields of an entry the write statements take. */
export type EntryValues = {
  date: string;
  kind: string;
  amount: number;
  merchant: string;
  memo: string;
  paymentMethod?: string | null | undefined;
};

export const maxClassify = 200;

const select = `SELECT e.id, e.entry_date, e.kind, e.amount, e.category_id, c.name AS category_name,
    e.merchant, e.memo, e.payment_method
  FROM ledger_entries e LEFT JOIN ledger_categories c ON c.id = e.category_id`;

type Db = Pick<Pool, 'query'>;

/** One page of entries for the WHERE clause of `listFilter`, newest first, and how many entries match it. */
export async function selectPage(
  db: Db,
  filter: { where: string; params: unknown[] },
  pageSize: number,
  offset: number,
) {
  const { where, params } = filter;
  const n = params.length;
  const [list, count] = await Promise.all([
    db.query<Row>(
      `${select} ${where} ORDER BY e.entry_date DESC, e.id DESC LIMIT $${n + 1} OFFSET $${n + 2}`,
      [...params, pageSize, offset],
    ),
    db.query<{ total: string }>(`SELECT count(*) AS total FROM ledger_entries e ${where}`, params),
  ]);
  return { rows: list.rows, total: Number(onlyRow(count.rows).total) };
}

/** An entry still to be classified. A transfer (a savings deposit) never has a category, so it is not one (#390, #577). */
export const uncategorized = `e.category_id IS NULL AND e.kind <> 'transfer'`;

/** The uncategorized entries, newest first, for the classify screen. */
export async function selectUncategorized(db: Db) {
  const { rows } = await db.query<Row>(
    `${select} WHERE ${uncategorized} ORDER BY e.entry_date DESC, e.id DESC LIMIT ${maxClassify}`,
  );
  return rows;
}

export async function selectEntry(db: Db, id: number) {
  const { rows } = await db.query<Row>(`${select} WHERE e.id = $1`, [id]);
  return rows[0];
}

/** Locks the entry until the transaction ends; false when it is gone. */
export async function lockEntry(client: PoolClient, id: number) {
  const { rows } = await client.query('SELECT 1 FROM ledger_entries WHERE id = $1 FOR UPDATE', [
    id,
  ]);
  return rows.length > 0;
}

export async function selectKind(db: Db, id: number) {
  const { rows } = await db.query<{ kind: string }>(
    'SELECT kind FROM ledger_entries WHERE id = $1',
    [id],
  );
  return rows[0]?.kind;
}

export async function selectCategory(db: Db, id: number) {
  const { rows } = await db.query<{ kind: string; hidden: boolean }>(
    'SELECT kind, hidden FROM ledger_categories WHERE id = $1',
    [id],
  );
  return rows[0];
}

/** Uncategorized unless a rule matches, decided in the same statement as the write. */
export async function insertRuled(db: Db, body: EntryValues) {
  const { rows } = await db.query<{ id: number }>(
    `INSERT INTO ledger_entries (entry_date, kind, amount, category_id, merchant, memo, payment_method)
         VALUES ($1::date, $2::text, $3::bigint, ${ruleCategorySql('$2::text', '$4::text')}, $4::text, $5::text, $6::text)
         RETURNING id`,
    [body.date, body.kind, body.amount, body.merchant, body.memo, body.paymentMethod ?? null],
  );
  return onlyRow(rows).id;
}

/** One statement: the row is written only if the category is still visible and of the same kind. */
export async function insertCategorized(db: Db, body: EntryValues & { categoryId: number }) {
  const { rows } = await db.query<{ id: number }>(
    `INSERT INTO ledger_entries (entry_date, kind, amount, category_id, merchant, memo, payment_method)
         SELECT $1::date, $2, $3::bigint, c.id, $5::text, $6::text, $7::text FROM ledger_categories c
         WHERE c.id = $4 AND c.kind = $2 AND NOT c.hidden
         RETURNING id`,
    [
      body.date,
      body.kind,
      body.amount,
      body.categoryId,
      body.merchant,
      body.memo,
      body.paymentMethod ?? null,
    ],
  );
  return rows[0]?.id;
}

/** Update that lets a matching rule pick the category; the id of the updated entry, or undefined when it is gone. */
export async function updateRuled(db: Db, id: number, body: EntryValues) {
  const { rows } = await db.query<{ id: number }>(
    `UPDATE ledger_entries
         SET entry_date = $2::date, kind = $3::text, amount = $4::bigint,
             category_id = ${ruleCategorySql('$3::text', '$5::text')}, merchant = $5::text, memo = $6::text,
             payment_method = CASE WHEN $7::boolean THEN $8::text ELSE payment_method END,
             updated_at = now()
         WHERE id = $1 RETURNING id`,
    [
      id,
      body.date,
      body.kind,
      body.amount,
      body.merchant,
      body.memo,
      body.paymentMethod !== undefined,
      body.paymentMethod ?? null,
    ],
  );
  return rows[0]?.id;
}

/** The hidden-category exception compares with the entry's category at write time, not at the check. */
export async function updateCategorized(
  db: Db,
  id: number,
  body: EntryValues & { categoryId: number },
) {
  const { rows } = await db.query<{ id: number }>(
    `UPDATE ledger_entries e
         SET entry_date = $2, kind = $3, amount = $4, category_id = $5, merchant = $6, memo = $7,
             payment_method = CASE WHEN $8::boolean THEN $9::text ELSE e.payment_method END,
             updated_at = now()
         FROM ledger_categories c
         WHERE e.id = $1 AND c.id = $5 AND c.kind = $3
           AND (NOT c.hidden OR c.id = e.category_id)
         RETURNING e.id`,
    [
      id,
      body.date,
      body.kind,
      body.amount,
      body.categoryId,
      body.merchant,
      body.memo,
      body.paymentMethod !== undefined,
      body.paymentMethod ?? null,
    ],
  );
  return rows[0]?.id;
}

/** #417 The savings account a deposit entry belongs to, if any. */
export async function selectDepositAccount(db: Db, entryId: number) {
  const { rows } = await db.query<{ name: string }>(
    `SELECT s.name FROM ledger_savings_runs r JOIN ledger_savings s ON s.id = r.savings_id WHERE r.entry_id = $1`,
    [entryId],
  );
  return rows[0]?.name;
}

export async function deleteEntry(db: Db, id: number) {
  const { rowCount } = await db.query('DELETE FROM ledger_entries WHERE id = $1', [id]);
  return rowCount ?? 0;
}

type Classified = { classified: number; skipped: number; rulesAdded: number; rulesUpdated: number };

/** The bulk classification in one transaction. Throws the failure `refuse` names for a missing or hidden category. */
export async function classifyEntries(
  pool: Pool,
  ids: number[],
  categoryId: number,
  remember: boolean,
  refuse: { missing: () => Error; hidden: () => Error },
): Promise<Classified> {
  return inTransaction(pool, async (client) => {
    // FOR SHARE: the category cannot be hidden or changed until this commits.
    const category = (
      await client.query<{ kind: string; hidden: boolean }>(
        'SELECT kind, hidden FROM ledger_categories WHERE id = $1 FOR SHARE',
        [categoryId],
      )
    ).rows[0];
    if (!category) throw refuse.missing();
    if (category.hidden) throw refuse.hidden();
    // Entries of the other kind are skipped like those classified meanwhile, so the rest are still
    // classified (#199); the update below only touches rows of the category's kind.
    const updated = await client.query<{ merchant: string }>(
      // Rows are locked in id order first, so two overlapping bulk classifications wait instead of deadlocking.
      `WITH target AS (
           SELECT id FROM ledger_entries WHERE id = ANY($1::bigint[]) ORDER BY id FOR UPDATE
         )
         UPDATE ledger_entries e SET category_id = $2, updated_at = now()
         FROM target WHERE e.id = target.id AND e.kind = $3 AND e.category_id IS NULL
         RETURNING e.merchant`,
      [ids, categoryId, category.kind],
    );
    let rulesAdded = 0;
    let rulesUpdated = 0;
    if (remember) {
      // One rule per merchant (ignoring letter case); an existing rule for it now points at this category.
      // A rule that already points there is left alone and not counted. `xmax = 0` marks a new row: an
      // implementation detail of PostgreSQL (true for ordinary tables up to 17), not a documented API.
      const saved = await client.query<{ added: boolean }>(
        `INSERT INTO ledger_category_rules (keyword, kind, category_id)
           SELECT DISTINCT ON (lower(m)) m, $2::text, $3::bigint FROM unnest($1::text[]) AS m
           WHERE m <> '' ORDER BY lower(m), m
           ON CONFLICT (user_id, kind, lower(keyword))
           DO UPDATE SET category_id = EXCLUDED.category_id, updated_at = now()
           WHERE ledger_category_rules.category_id <> EXCLUDED.category_id
           RETURNING (xmax = 0) AS added`,
        [updated.rows.map((row) => row.merchant), category.kind, categoryId],
      );
      rulesAdded = saved.rows.filter((row) => row.added).length;
      rulesUpdated = saved.rows.length - rulesAdded;
    }
    const classified = updated.rowCount ?? 0;
    // Skipped: of the other kind, already categorized, or deleted meanwhile.
    return { classified, skipped: ids.length - classified, rulesAdded, rulesUpdated };
  });
}

/** #154 A suggestion for each entry of the uncategorized list whose merchant was classified before. */
export async function suggestionsForUncategorized(pool: Pool) {
  const [list, history] = await Promise.all([
    pool.query<{ id: number; kind: 'income' | 'expense'; merchant: string }>(
      `SELECT id, kind, merchant FROM ledger_entries WHERE category_id IS NULL AND kind <> 'transfer'
         ORDER BY entry_date DESC, id DESC LIMIT ${maxClassify}`,
    ),
    loadHistory(pool),
  ]);
  const suggestFor = suggester(history);
  return list.rows.flatMap((entry) => {
    const found = suggestFor(entry);
    return found ? [{ entryId: entry.id, ...found }] : [];
  });
}

/** #154 Classifies the chosen entries by their suggestion, worked out again here; the number classified. */
export async function applySuggestions(pool: Pool, ids: number[]) {
  return inTransaction(pool, async (client) => {
    // Locked in id order, like /classify, so the merchant and kind cannot change before the update.
    const targets = await client.query<{
      id: number;
      kind: 'income' | 'expense';
      merchant: string;
    }>(
      `SELECT id, kind, merchant FROM ledger_entries
         WHERE id = ANY($1::bigint[]) AND category_id IS NULL AND kind <> 'transfer' ORDER BY id FOR UPDATE`,
      [ids],
    );
    const suggestFor = suggester(await loadHistory(client));
    const picks = targets.rows.flatMap((entry) => {
      const found = suggestFor(entry);
      return found ? [{ id: entry.id, categoryId: found.categoryId }] : [];
    });
    if (picks.length === 0) return 0;
    // FOR SHARE: a category cannot be hidden or change kind until this commits.
    const { rowCount } = await client.query(
      `WITH pick AS (
           SELECT p.id, p.category_id FROM unnest($1::bigint[], $2::bigint[]) AS p(id, category_id)
         ), shown AS (
           SELECT c.id, c.kind FROM ledger_categories c
           WHERE c.id IN (SELECT category_id FROM pick) AND NOT c.hidden FOR SHARE
         )
         UPDATE ledger_entries e SET category_id = pick.category_id, updated_at = now()
         FROM pick JOIN shown ON shown.id = pick.category_id
         WHERE e.id = pick.id AND e.kind = shown.kind AND e.category_id IS NULL`,
      [picks.map((pick) => pick.id), picks.map((pick) => pick.categoryId)],
    );
    return rowCount ?? 0;
  });
}

/** Applies the current rules to uncategorized entries only; categorized entries are never touched. */
export async function applyRules(pool: Pool) {
  const { rowCount } = await pool.query(
    `UPDATE ledger_entries e SET category_id = m.category_id, updated_at = now()
       FROM (
         SELECT u.id, u.kind, u.merchant, ${ruleCategorySql('u.kind', 'u.merchant')} AS category_id
         FROM ledger_entries u WHERE u.category_id IS NULL AND u.merchant <> ''
       ) m
       -- The kind and merchant are checked again on the row being updated: an edit committed while this runs
       -- must not get a category picked for its old kind or merchant.
       WHERE e.id = m.id AND m.category_id IS NOT NULL AND e.category_id IS NULL
         AND e.kind = m.kind AND e.merchant = m.merchant`,
  );
  return rowCount ?? 0;
}
