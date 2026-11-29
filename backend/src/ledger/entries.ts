import { Router } from 'express';
import type { Pool } from 'pg';
import { z } from 'zod/v4';

import { MAX_WON, MAX_WON_TEXT, serviceDate as date } from '../contract.js';
import { inTransaction } from '../db.js';
import { won } from '../money.js';
import { HttpError, parseId } from '../standard/http.js';
import { clearSplits, isSplit, loadSplits, splitsBody, writeSplitEntry } from './entry-splits.js';
import { merchantText, ruleCategorySql } from './rules.js';
import { loadHistory, suggester } from './suggestions.js';

// #38 Income and expense entries: whole-won amounts, a date in the service calendar, a category of the same kind.
// #60 An entry may have a merchant and may be uncategorized (category NULL, "Uncategorized"). Saved without a
// category, it gets the category of the matching keyword rule if there is one; a chosen category is kept.

const amount = z
  .number({ error: 'Enter the amount as a number' })
  // First: a number past the safe range is not a safe integer either, and only "too large" is useful.
  .max(MAX_WON, { error: `Enter an amount of ${MAX_WON_TEXT} or less`, abort: true })
  .int('Enter the amount as a whole number of won')
  .min(0, 'The amount must be ₩0 or more');

const categoryId = z
  .number({ error: 'Choose a category' })
  .int('Choose a category')
  .positive('Choose a category');

const paymentMethods = ['credit_card', 'debit_card', 'cash'] as const;
const paymentMethod = z.enum(paymentMethods, { error: 'Choose credit card, debit card or cash' });

const objectBody = { error: 'The request body must be a JSON object' };

export const entryBody = z.object(
  {
    date,
    kind: z.enum(['income', 'expense'], { error: 'Choose income or expense as the kind' }),
    amount,
    // null or left out: uncategorized unless a rule matches the merchant.
    categoryId: categoryId.nullable().default(null),
    merchant: merchantText('The merchant').default(''),
    // #296 How an expense was paid. Left out: a new entry has none, and an edit keeps the one it has. null clears it.
    paymentMethod: paymentMethod.nullable().optional(),
    // #292 Parts of an expense, each with a category and an amount that add up to the amount. Left out: a new entry is
    // not split, and an edit of a split entry is refused. null or []: undo the split (the entry keeps categoryId).
    splits: splitsBody.nullable().optional(),
    memo: z
      .string({ error: 'The note must be text' })
      .trim()
      .max(200, 'The note must be 200 characters or fewer')
      .default(''),
  },
  objectBody,
);
type EntryBody = z.infer<typeof entryBody>;

const pageSizes = { default: 50, max: 100 };
const positiveInt = (message: string) =>
  z
    .string({ error: message })
    .regex(/^[1-9]\d{0,8}$/, { error: message })
    .transform(Number);

// #39 Filters for the entry list. Every parameter is optional; `from` and `to` both include their own day.
export const listQuery = z
  .object({
    // `uncategorized=true` lists only entries without a category: the bulk classification list.
    uncategorized: z.enum(['true'], { error: 'uncategorized can only be true' }).optional(),
    from: date.optional(),
    to: date.optional(),
    kind: z
      .enum(['income', 'expense'], { error: 'Choose income or expense as the kind' })
      .optional(),
    // A category id, or `none` for Uncategorized.
    category: z
      .union([z.literal('none'), positiveInt('The category is not valid')], {
        error: 'The category is not valid',
      })
      .optional(),
    // Searched in the merchant and the memo, ignoring letter case.
    q: z
      .string({ error: 'The search term must be text' })
      .trim()
      .max(50, 'The search term must be 50 characters or fewer')
      .optional(),
    page: positiveInt('The page number is not valid').optional(),
    size: positiveInt('The page size is not valid')
      .pipe(z.number().max(pageSizes.max, `You can view at most ${pageSizes.max} entries per page`))
      .optional(),
  })
  .refine((query) => !query.from || !query.to || query.from <= query.to, {
    error: 'The start date is after the end date',
  });
export type ListQuery = z.infer<typeof listQuery>;

/** `%`, `_` and `\` typed by the user are matched as themselves in ILIKE (default escape `\`). */
const likePattern = (text: string) => `%${text.replace(/[\\%_]/g, (char) => `\\${char}`)}%`;

/** WHERE conditions and their parameters for the list filters. */
export function listFilter(query: ListQuery) {
  const conditions: string[] = [];
  const params: unknown[] = [];
  const add = (sql: (n: string) => string, value: unknown) => {
    params.push(value);
    conditions.push(sql(`$${params.length}`));
  };
  if (query.from) add((n) => `e.entry_date >= ${n}::date`, query.from);
  if (query.to) add((n) => `e.entry_date <= ${n}::date`, query.to);
  if (query.kind) add((n) => `e.kind = ${n}::text`, query.kind);
  if (query.category === 'none') conditions.push('e.category_id IS NULL');
  else if (query.category !== undefined)
    add(
      (n) =>
        `(e.category_id = ${n}::bigint OR EXISTS (SELECT 1 FROM ledger_entry_splits s WHERE s.entry_id = e.id AND s.category_id = ${n}::bigint))`,
      query.category,
    );
  if (query.q) add((n) => `(e.merchant ILIKE ${n} OR e.memo ILIKE ${n})`, likePattern(query.q));
  return { where: conditions.length ? `WHERE ${conditions.join(' AND ')}` : '', params };
}

const maxClassify = 200;
const entryIds = z
  .array(
    z.number({ error: 'The entry ID is not valid' }).int().positive('The entry ID is not valid'),
    {
      error: 'Select the entries to classify',
    },
  )
  .min(1, 'Select the entries to classify')
  .max(maxClassify, `You can classify at most ${maxClassify} entries at a time`);
export const applySuggestionsBody = z.object({ entryIds }, objectBody);
export const classifyBody = z.object(
  {
    entryIds,
    categoryId,
    // Also save each merchant of the classified entries as a rule for this category.
    remember: z.boolean({ error: 'The save-as-rule flag is not valid' }).default(false),
  },
  objectBody,
);

type Row = {
  id: number;
  entry_date: string;
  kind: 'income' | 'expense' | 'transfer';
  amount: string;
  category_id: number | null;
  category_name: string | null;
  merchant: string;
  memo: string;
  payment_method: (typeof paymentMethods)[number] | null;
};

const select = `SELECT e.id, e.entry_date, e.kind, e.amount, e.category_id, c.name AS category_name,
    e.merchant, e.memo, e.payment_method
  FROM ledger_entries e LEFT JOIN ledger_categories c ON c.id = e.category_id`;

// pg returns bigint as a string; amounts stay exact as long as they are safe integers.
const toEntry = (row: Row, splits: Splits = []) => ({
  id: row.id,
  date: row.entry_date,
  kind: row.kind,
  amount: won(row.amount),
  categoryId: row.category_id === null ? null : row.category_id,
  categoryName: row.category_name,
  merchant: row.merchant,
  memo: row.memo,
  paymentMethod: row.payment_method,
  // #292 Empty unless the payment is split; then the parts add up to the amount.
  splits,
});

type Splits = { categoryId: number; categoryName: string; amount: number }[];

/** Entries with their parts (one query for the page). */
async function present(db: Pick<Pool, 'query'>, rows: Row[]) {
  const parts = await loadSplits(
    db,
    rows.map((row) => row.id),
  );
  return rows.map((row) => toEntry(row, parts.get(row.id)));
}

/**
 * The category must exist and match the entry's kind. A hidden category is refused for a new choice, but an
 * entry may keep the hidden category it already has (`keep`). This gives the message; the write
 * repeats the same conditions so a category hidden in between cannot slip through.
 */
async function checkCategory(
  pool: Pool,
  body: { categoryId: number; kind: string },
  keep?: number | null,
) {
  const { rows } = await pool.query<{ kind: string; hidden: boolean }>(
    'SELECT kind, hidden FROM ledger_categories WHERE id = $1',
    [body.categoryId],
  );
  const category = rows[0];
  if (!category) throw new HttpError(400, 'Category not found');
  if (category.kind !== body.kind) {
    throw new HttpError(400, "The category's kind does not match the entry's kind");
  }
  if (category.hidden && body.categoryId !== keep) {
    throw new HttpError(400, 'Cannot add a new entry to a hidden category');
  }
}

// Backstop only: the write's own conditions already require a category of the same kind. If the foreign key
// ever fails anyway, answer like the check does instead of with a 500.
async function writing<T>(run: () => Promise<T>) {
  try {
    return await run();
  } catch (error) {
    if ((error as { code?: unknown }).code === '23503') {
      throw new HttpError(400, "The category's kind does not match the entry's kind");
    }
    throw error;
  }
}

const changedMeanwhile = 'The category just changed. Try again';

async function findEntry(pool: Pool, id: number) {
  const { rows } = await pool.query<Row>(`${select} WHERE e.id = $1`, [id]);
  if (!rows[0]) throw new HttpError(404, 'Entry not found');
  return rows[0];
}

type Chosen = EntryBody & { categoryId: number };
const chosen = (body: EntryBody): body is Chosen => body.categoryId !== null;

/** One page of the entries that match the filters, newest first. The list route and the AI tool share it. */
export async function listEntries(db: Pick<Pool, 'query'>, query: ListQuery) {
  const page = query.page ?? 1;
  const pageSize = query.size ?? pageSizes.default;
  const { where, params } = listFilter(query);
  const n = params.length;
  const [list, count] = await Promise.all([
    db.query<Row>(
      `${select} ${where} ORDER BY e.entry_date DESC, e.id DESC LIMIT $${n + 1} OFFSET $${n + 2}`,
      [...params, pageSize, (page - 1) * pageSize],
    ),
    db.query<{ total: string }>(`SELECT count(*) AS total FROM ledger_entries e ${where}`, params),
  ]);
  return {
    entries: await present(db, list.rows),
    total: Number(count.rows[0].total),
    page,
    pageSize,
  };
}

export function entriesRouter(pool: Pool) {
  const router = Router();

  // The latest entries first, filtered and split into pages (#39). `total` counts every matching entry.
  router.get('/', async (req, res) => {
    const query = listQuery.parse(req.query);
    if (query.uncategorized) {
      const { rows } = await pool.query<Row>(
        `${select} WHERE e.category_id IS NULL AND e.kind <> 'transfer' ORDER BY e.entry_date DESC, e.id DESC LIMIT ${maxClassify}`,
      );
      res.json({ entries: await present(pool, rows) });
      return;
    }
    res.json(await listEntries(pool, query));
  });

  router.post('/', async (req, res) => {
    const body = entryBody.parse(req.body);
    if (body.splits && body.splits.length > 0) {
      if (body.kind !== 'expense') throw new HttpError(400, 'Only an expense can be split');
      const id = await writeSplitEntry(pool, null, body, body.splits);
      res.status(201).json({ entry: (await present(pool, [await findEntry(pool, id)]))[0] });
      return;
    }
    if (!chosen(body)) {
      // Uncategorized unless a rule matches, decided in the same statement as the write.
      const { rows } = await pool.query<{ id: number }>(
        `INSERT INTO ledger_entries (entry_date, kind, amount, category_id, merchant, memo, payment_method)
         VALUES ($1::date, $2::text, $3::bigint, ${ruleCategorySql('$2::text', '$4::text')}, $4::text, $5::text, $6::text)
         RETURNING id`,
        [body.date, body.kind, body.amount, body.merchant, body.memo, body.paymentMethod ?? null],
      );
      res
        .status(201)
        .json({ entry: (await present(pool, [await findEntry(pool, rows[0].id)]))[0] });
      return;
    }
    await checkCategory(pool, body);
    // One statement: the row is written only if the category is still visible and of the same kind.
    const { rows } = await writing(() =>
      pool.query<{ id: number }>(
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
      ),
    );
    if (!rows[0]) {
      await checkCategory(pool, body); // names what changed, e.g. the category was just hidden
      throw new HttpError(409, changedMeanwhile);
    }
    res.status(201).json({ entry: (await present(pool, [await findEntry(pool, rows[0].id)]))[0] });
  });

  // Bulk classification of uncategorized entries. Entries that got a category meanwhile are left alone.
  router.post('/classify', async (req, res) => {
    const body = classifyBody.parse(req.body);
    const ids = [...new Set(body.entryIds)];
    const result = await inTransaction(pool, async (client) => {
      // FOR SHARE: the category cannot be hidden or changed until this commits.
      const category = (
        await client.query<{ kind: string; hidden: boolean }>(
          'SELECT kind, hidden FROM ledger_categories WHERE id = $1 FOR SHARE',
          [body.categoryId],
        )
      ).rows[0];
      if (!category) throw new HttpError(400, 'Category not found');
      if (category.hidden) throw new HttpError(400, 'Cannot classify into a hidden category');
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
        [ids, body.categoryId, category.kind],
      );
      let rulesAdded = 0;
      let rulesUpdated = 0;
      if (body.remember) {
        // One rule per merchant (ignoring letter case); an existing rule for it now points at this category.
        // A rule that already points there is left alone and not counted. `xmax = 0` marks a new row: an
        // implementation detail of PostgreSQL (true for ordinary tables up to 17), not a documented API.
        const saved = await client.query<{ added: boolean }>(
          `INSERT INTO ledger_category_rules (keyword, kind, category_id)
           SELECT DISTINCT ON (lower(m)) m, $2::text, $3::bigint FROM unnest($1::text[]) AS m
           WHERE m <> '' ORDER BY lower(m), m
           ON CONFLICT (kind, lower(keyword))
           DO UPDATE SET category_id = EXCLUDED.category_id, updated_at = now()
           WHERE ledger_category_rules.category_id <> EXCLUDED.category_id
           RETURNING (xmax = 0) AS added`,
          [updated.rows.map((row) => row.merchant), category.kind, body.categoryId],
        );
        rulesAdded = saved.rows.filter((row) => row.added).length;
        rulesUpdated = saved.rows.length - rulesAdded;
      }
      const classified = updated.rowCount ?? 0;
      // Skipped: of the other kind, already categorized, or deleted meanwhile.
      return { classified, skipped: ids.length - classified, rulesAdded, rulesUpdated };
    });
    res.json(result);
  });

  // #154 A suggestion for each entry of the uncategorized list whose merchant was classified before.
  router.get('/suggestions', async (_req, res) => {
    const [list, history] = await Promise.all([
      pool.query<{ id: number; kind: 'income' | 'expense'; merchant: string }>(
        `SELECT id, kind, merchant FROM ledger_entries WHERE category_id IS NULL AND kind <> 'transfer'
         ORDER BY entry_date DESC, id DESC LIMIT ${maxClassify}`,
      ),
      loadHistory(pool),
    ]);
    const suggestFor = suggester(history);
    const suggestions = list.rows.flatMap((entry) => {
      const found = suggestFor(entry);
      return found ? [{ entryId: entry.id, ...found }] : [];
    });
    res.json({ suggestions });
  });

  // #154 Classifies the chosen entries by their suggestion, worked out again here; entries without one, or
  // classified meanwhile, are skipped. No rule is saved.
  router.post('/apply-suggestions', async (req, res) => {
    const ids = [...new Set(applySuggestionsBody.parse(req.body).entryIds)];
    const result = await inTransaction(pool, async (client) => {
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
    res.json({ classified: result, skipped: ids.length - result });
  });

  // Applies the current rules to uncategorized entries only; categorized entries are never touched.
  router.post('/apply-rules', async (_req, res) => {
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
    res.json({ classified: rowCount ?? 0 });
  });

  router.put('/:id', async (req, res) => {
    const id = parseId(req.params.id, 'entry');
    const body = entryBody.parse(req.body);
    // #390 A savings deposit (kind transfer) is written by its account, not edited like spending.
    const existing = await pool.query<{ kind: string }>(
      'SELECT kind FROM ledger_entries WHERE id = $1',
      [id],
    );
    if (existing.rows[0]?.kind === 'transfer') {
      throw new HttpError(409, 'A savings deposit cannot be edited');
    }
    if (body.splits && body.splits.length > 0) {
      if (body.kind !== 'expense') throw new HttpError(400, 'Only an expense can be split');
      await writeSplitEntry(pool, id, body, body.splits);
      res.json({ entry: (await present(pool, [await findEntry(pool, id)]))[0] });
      return;
    }
    if (body.splits === undefined) {
      // A split entry is edited with its parts, so its amount and category can never drift from them.
      if (await isSplit(pool, id)) {
        throw new HttpError(
          400,
          'This payment is split. Send its parts, or splits: null to undo the split',
        );
      }
    } else {
      await clearSplits(pool, id);
    }
    if (!chosen(body)) {
      const { rows } = await pool.query<{ id: number }>(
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
      if (!rows[0]) throw new HttpError(404, 'Entry not found');
      res.json({ entry: (await present(pool, [await findEntry(pool, id)]))[0] });
      return;
    }
    const current = await findEntry(pool, id);
    await checkCategory(pool, body, current.category_id === null ? null : current.category_id);
    // The hidden-category exception compares with the entry's category at write time, not at the check.
    const { rows } = await writing(() =>
      pool.query<{ id: number }>(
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
      ),
    );
    if (!rows[0]) {
      const latest = await findEntry(pool, id); // 404 if it was deleted meanwhile
      await checkCategory(pool, body, latest.category_id === null ? null : latest.category_id);
      throw new HttpError(409, changedMeanwhile);
    }
    res.json({ entry: (await present(pool, [await findEntry(pool, id)]))[0] });
  });

  router.delete('/:id', async (req, res) => {
    const id = parseId(req.params.id, 'entry');
    // #417 A deposit of a savings account raised its cash asset: deleting only the entry would leave the asset and the
    // account's count of paid months as they are. Its account is removed on the savings screen instead.
    const account = await pool.query<{ name: string }>(
      `SELECT s.name FROM ledger_savings_runs r JOIN ledger_savings s ON s.id = r.savings_id WHERE r.entry_id = $1`,
      [id],
    );
    if (account.rows[0]) {
      throw new HttpError(
        409,
        `This is a deposit of the savings account "${account.rows[0].name}". Its deposits can be deleted after the account is removed on the Savings screen`,
      );
    }
    const { rowCount } = await pool.query('DELETE FROM ledger_entries WHERE id = $1', [id]);
    if (!rowCount) throw new HttpError(404, 'Entry not found');
    res.status(204).end();
  });

  return router;
}
