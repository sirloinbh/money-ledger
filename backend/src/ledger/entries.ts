import { Router } from 'express';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod/v4';

import { MAX_WON, MAX_WON_TEXT, serviceDate as date } from '../contract.js';
import { inTransaction } from '../db.js';
import { won } from '../money.js';
import { HttpError, parseId } from '../standard/http.js';
import {
  applyRules,
  applySuggestions,
  classifyEntries,
  deleteEntry,
  insertCategorized,
  insertRuled,
  lockEntry,
  maxClassify,
  type Row,
  selectCategory,
  selectDepositAccount,
  selectEntry,
  selectKind,
  selectPage,
  selectUncategorized,
  suggestionsForUncategorized,
  uncategorized,
  updateCategorized,
  updateRuled,
} from './entries-store.js';
import { clearSplits, isSplit, loadSplits, splitsBody, writeSplitEntry } from './entry-splits.js';
import { merchantText } from './rules.js';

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
    from: z.optional(date),
    to: z.optional(date),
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
  if (query.category === 'none') conditions.push(uncategorized);
  else if (query.category !== undefined)
    add(
      (n) =>
        `(e.category_id = ${n}::bigint OR EXISTS (SELECT 1 FROM ledger_entry_splits s WHERE s.entry_id = e.id AND s.category_id = ${n}::bigint))`,
      query.category,
    );
  if (query.q) add((n) => `(e.merchant ILIKE ${n} OR e.memo ILIKE ${n})`, likePattern(query.q));
  return { where: conditions.length ? `WHERE ${conditions.join(' AND ')}` : '', params };
}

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
  db: Pool | PoolClient,
  body: { categoryId: number; kind: string },
  keep?: number | null,
) {
  const category = await selectCategory(db, body.categoryId);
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

async function findEntry(db: Pool | PoolClient, id: number) {
  const row = await selectEntry(db, id);
  if (!row) throw new HttpError(404, 'Entry not found');
  return row;
}

type Chosen = EntryBody & { categoryId: number };
const chosen = (body: EntryBody): body is Chosen => body.categoryId !== null;

/** One page of the entries that match the filters, newest first. The list route and the AI tool share it. */
export async function listEntries(db: Pick<Pool, 'query'>, query: ListQuery) {
  const page = query.page ?? 1;
  const pageSize = query.size ?? pageSizes.default;
  const { rows, total } = await selectPage(db, listFilter(query), pageSize, (page - 1) * pageSize);
  return { entries: await present(db, rows), total, page, pageSize };
}

export function entriesRouter(pool: Pool) {
  const router = Router();

  // The latest entries first, filtered and split into pages (#39). `total` counts every matching entry.
  router.get('/', async (req, res) => {
    const query = listQuery.parse(req.query);
    if (query.uncategorized) {
      res.json({ entries: await present(pool, await selectUncategorized(pool)) });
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
      const id = await insertRuled(pool, body);
      res.status(201).json({ entry: (await present(pool, [await findEntry(pool, id)]))[0] });
      return;
    }
    await checkCategory(pool, body);
    const id = await writing(() => insertCategorized(pool, body));
    if (id === undefined) {
      await checkCategory(pool, body); // names what changed, e.g. the category was just hidden
      throw new HttpError(409, changedMeanwhile);
    }
    res.status(201).json({ entry: (await present(pool, [await findEntry(pool, id)]))[0] });
  });

  // Bulk classification of uncategorized entries. Entries that got a category meanwhile are left alone.
  router.post('/classify', async (req, res) => {
    const body = classifyBody.parse(req.body);
    const ids = [...new Set(body.entryIds)];
    res.json(
      await classifyEntries(pool, ids, body.categoryId, body.remember, {
        missing: () => new HttpError(400, 'Category not found'),
        hidden: () => new HttpError(400, 'Cannot classify into a hidden category'),
      }),
    );
  });

  router.get('/suggestions', async (_req, res) => {
    res.json({ suggestions: await suggestionsForUncategorized(pool) });
  });

  // Classifies the chosen entries by their suggestion; entries without one, or classified meanwhile, are skipped.
  router.post('/apply-suggestions', async (req, res) => {
    const ids = [...new Set(applySuggestionsBody.parse(req.body).entryIds)];
    const classified = await applySuggestions(pool, ids);
    res.json({ classified, skipped: ids.length - classified });
  });

  router.post('/apply-rules', async (_req, res) => {
    res.json({ classified: await applyRules(pool) });
  });

  router.put('/:id', async (req, res) => {
    const id = parseId(req.params.id, 'entry');
    const body = entryBody.parse(req.body);
    // #390 A savings deposit (kind transfer) is written by its account, not edited like spending.
    if ((await selectKind(pool, id)) === 'transfer') {
      throw new HttpError(409, 'A savings deposit cannot be edited');
    }
    if (body.splits && body.splits.length > 0) {
      if (body.kind !== 'expense') throw new HttpError(400, 'Only an expense can be split');
      await writeSplitEntry(pool, id, body, body.splits);
      res.json({ entry: (await present(pool, [await findEntry(pool, id)]))[0] });
      return;
    }
    // #567 One transaction with the entry row locked: a refused save leaves the parts of a split as they were.
    await inTransaction(pool, async (client) => {
      if (!(await lockEntry(client, id))) throw new HttpError(404, 'Entry not found');
      // A split entry is edited with its parts, so its amount and category can never drift from them.
      if (body.splits === undefined && (await isSplit(client, id))) {
        throw new HttpError(
          400,
          'This payment is split. Send its parts, or splits: null to undo the split',
        );
      }
      if (chosen(body)) {
        const { category_id: keep } = await findEntry(client, id);
        await checkCategory(client, body, keep);
        const updated = await writing(() => updateCategorized(client, id, body));
        if (updated === undefined) {
          // The entry is locked, so its category was hidden or deleted after the check.
          await checkCategory(client, body, keep);
          throw new HttpError(409, changedMeanwhile);
        }
      } else {
        await updateRuled(client, id, body);
      }
      if (body.splits !== undefined) await clearSplits(client, id);
    });
    res.json({ entry: (await present(pool, [await findEntry(pool, id)]))[0] });
  });

  router.delete('/:id', async (req, res) => {
    const id = parseId(req.params.id, 'entry');
    // #417 A deposit of a savings account raised its cash asset: deleting only the entry would leave the asset and the
    // account's count of paid months as they are. Its account is removed on the savings screen instead.
    const account = await selectDepositAccount(pool, id);
    if (account !== undefined) {
      throw new HttpError(
        409,
        `This is a deposit of the savings account "${account}". Its deposits can be deleted after the account is removed on the Savings screen`,
      );
    }
    if (!(await deleteEntry(pool, id))) throw new HttpError(404, 'Entry not found');
    res.status(204).end();
  });

  return router;
}
