import { Router } from 'express';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod/v4';

import { MAX_WON, MAX_WON_TEXT } from '../contract.js';
import { requireRow } from '../data/rows.js';
import { inTransaction } from '../db.js';
import { won } from '../money.js';
import { HttpError, parseId } from '../standard/http.js';
import {
  confirmRun,
  entryIsSplit,
  insertExpenseEntry,
  insertFixedCost,
  insertRun,
  type ItemRow,
  linkRunEntry,
  lockItemCategory,
  lockRunEntryId,
  selectCategoryFlags,
  selectDue,
  selectItem,
  selectItems,
  selectLastConfirmedAmount,
  selectMonthTotals,
  setEntryAmount,
  updateFixedCost,
} from './fixed-costs-store.js';
import { addDueLoans } from './loans.js';
import { monthField } from './month.js';
import { addDueSavings } from './savings.js';

// #43 Fixed costs (decisions 2026-11-15, database/migrations/020_ledger_fixed_costs.sql). Each item adds one
// expense entry a month on its day (a day past the month's end means the last day). The app calls POST /generate
// when it opens: every due month without a run gets its entry, skipped months included. A variable item's entry
// is an estimate (the last confirmed amount, or the item's amount the first time) until the user confirms it.
// Changing an item only affects entries added later.
// #201: a hidden category is refused for a new choice, like a new entry. An item whose category is hidden later adds
// no entries while it stays hidden; its months are added once the category is shown again or the item moves to a
// visible category (every due month without a run gets its entry).

const objectBody = { error: 'The request body must be a JSON object' };

const name = z
  .string({ error: 'Enter a name' })
  .trim()
  .min(1, 'Enter a name')
  .max(30, 'The name must be 30 characters or fewer');
const amount = z
  .number({ error: 'Enter the amount as a number' })
  // First: a number past the safe range is not a safe integer either, and only "too large" is useful.
  .max(MAX_WON, { error: `Enter an amount of ${MAX_WON_TEXT} or less`, abort: true })
  .int('Enter the amount as a whole number of won')
  .min(0, 'The amount must be ₩0 or more');
const categoryId = z
  .number({ error: 'Choose an expense category' })
  .int('Choose an expense category')
  .positive('Choose an expense category');
const dayOfMonth = z
  .number({ error: 'Enter the day of the month as a number' })
  .int('Enter the day of the month as a whole number')
  .min(1, 'Enter a day between 1 and 31')
  .max(31, 'Enter a day between 1 and 31');
const variable = z.boolean({ error: 'variable must be true or false' });

export const createBody = z.object(
  { name, categoryId, amount, variable, dayOfMonth, startMonth: monthField('the start month') },
  objectBody,
);
export const updateBody = z
  .object(
    {
      name: name.optional(),
      categoryId: categoryId.optional(),
      amount: amount.optional(),
      variable: variable.optional(),
      dayOfMonth: dayOfMonth.optional(),
      active: z.boolean({ error: 'active must be true or false' }).optional(),
    },
    objectBody,
  )
  .refine((body) => Object.values(body).some((value) => value !== undefined), {
    error: 'Nothing to change',
  });
export const confirmBody = z.object({ amount }, objectBody);
export const monthQuery = z.object({ month: monthField('the month') });

const toItem = (row: ItemRow) => ({
  id: row.id,
  name: row.name,
  categoryId: row.category_id,
  categoryName: row.category_name,
  // true while the category is hidden: no entries are added until it is shown again or the item moves.
  categoryHidden: row.category_hidden,
  amount: won(row.amount),
  variable: row.variable,
  dayOfMonth: row.day_of_month,
  startMonth: row.start_month,
  active: row.active,
  // This month's entry, or null when it is not due yet, was not added (stopped), or was deleted.
  entry:
    row.entry_id === null
      ? null
      : {
          id: row.entry_id,
          date: row.entry_date!,
          amount: won(row.entry_amount),
          // true while a variable amount is still the estimate.
          estimated: row.confirmed === false,
        },
});

const thisMonth = (today: string) => `${today.slice(0, 7)}-01`;

/** How far back a new item may start. */
const maxPastMonths = 24;
/** "2026-11" or "2026-11-16" → a month count, so two months can be compared and subtracted. */
const monthIndex = (value: string) => Number(value.slice(0, 4)) * 12 + Number(value.slice(5, 7));

/** Adds every due entry that is missing. Returns how many were added. */
async function addDueEntries(client: PoolClient, today: string) {
  let added = 0;
  for (const due of await selectDue(client, today)) {
    if (!(await insertRun(client, due))) continue;
    const estimate = due.variable
      ? await selectLastConfirmedAmount(client, due.id, due.month)
      : undefined;
    const entryId = await insertExpenseEntry(client, {
      date: due.entry_date,
      amount: estimate ?? due.amount,
      categoryId: due.category_id,
      memo: due.name,
    });
    await linkRunEntry(client, due.id, due.month, entryId);
    added += 1;
  }
  return added;
}

/**
 * Adds the entries due by `today` in one transaction (the app on open and the daily job, #185). #389 The due months of
 * the loans are added right after (their own transaction), so both callers pick them up without a new call.
 */
export const addDueFixedCosts = async (pool: Pool, today: string) =>
  (await inTransaction(pool, (client) => addDueEntries(client, today))) +
  (await addDueLoans(pool, today)) +
  (await addDueSavings(pool, today));

/**
 * A new category choice must be a visible expense category. FOR SHARE: it cannot be hidden or change kind until the
 * write commits.
 */
async function checkCategory(client: PoolClient, categoryId: number) {
  const category = await selectCategoryFlags(client, categoryId);
  if (category?.kind !== 'expense') throw new HttpError(422, 'Choose an expense category');
  if (category.hidden) throw new HttpError(422, 'Choose a category that is not hidden');
}

/** A category that is missing or not an expense category breaks the (category_id, kind) key. */
function refuseCategory(error: unknown): never {
  if ((error as { code?: unknown }).code === '23503') {
    throw new HttpError(422, 'Choose an expense category');
  }
  throw error;
}

export function fixedCostsRouter(pool: Pool, { today }: { today: () => string }) {
  const router = Router();

  // The items with this month's entry, and the month's spending split into fixed costs and the rest.
  router.get('/', async (req, res) => {
    const { month } = monthQuery.parse(req.query);
    const first = `${month}-01`;
    const [items, totals] = await Promise.all([
      selectItems(pool, first),
      selectMonthTotals(pool, first),
    ]);
    res.json({
      month,
      fixedCosts: items.map(toItem),
      // Expense entries dated this month: those added by fixed costs, and all other spending.
      totals: { fixed: won(totals.fixed), other: won(totals.other) },
    });
  });

  router.post('/', async (req, res) => {
    const body = createBody.parse(req.body);
    // A typo like 2006 for 2026 would add hundreds of entries at once, which the user then has to delete one by one.
    if (monthIndex(body.startMonth) < monthIndex(today()) - maxPastMonths) {
      throw new HttpError(422, `The start month can be at most ${maxPastMonths} months ago`);
    }
    const row = await inTransaction(pool, async (client) => {
      await checkCategory(client, body.categoryId);
      const created = await insertFixedCost(client, body).catch(refuseCategory);
      // The same shape as the list: this month's entry is null until /generate adds it.
      return selectItem(client, created, thisMonth(today()));
    });
    res.status(201).json({ fixedCost: toItem(requireRow(row)) });
  });

  router.patch('/:id', async (req, res) => {
    const id = parseId(req.params.id, 'fixed cost');
    const body = updateBody.parse(req.body);
    const row = await inTransaction(pool, async (client) => {
      const currentCategory = await lockItemCategory(client, id);
      if (currentCategory === undefined) throw new HttpError(404, 'Fixed cost not found');
      // The item may keep a category that was hidden after it was chosen; only a new choice is checked.
      if (body.categoryId !== undefined && String(body.categoryId) !== currentCategory) {
        await checkCategory(client, body.categoryId);
      }
      await updateFixedCost(client, id, body, thisMonth(today())).catch(refuseCategory);
      return selectItem(client, id, thisMonth(today()));
    });
    res.json({ fixedCost: toItem(requireRow(row)) });
  });

  router.post('/generate', async (_req, res) => {
    const added = await addDueFixedCosts(pool, today());
    res.json({ added });
  });

  // Confirms the actual amount of one month's entry: the entry takes the amount and stops being an estimate.
  router.put('/:id/months/:month', async (req, res) => {
    const id = parseId(req.params.id, 'fixed cost');
    const { month } = monthQuery.parse({ month: req.params.month });
    const body = confirmBody.parse(req.body);
    const entry = await inTransaction(pool, async (client) => {
      const entryId = await lockRunEntryId(client, id, `${month}-01`);
      const missing = 'There is no entry to confirm for that month';
      if (!entryId) throw new HttpError(404, missing);
      // A payment split in the entry list has parts that add up to its amount (#292): undo the split first.
      if (await entryIsSplit(client, entryId)) {
        throw new HttpError(
          409,
          'This entry was split in the entry list. Undo the split to confirm its amount',
        );
      }
      // An entry changed to income in the entry list is no longer this fixed cost's expense.
      if (!(await setEntryAmount(client, entryId, body.amount))) throw new HttpError(404, missing);
      await confirmRun(client, id, `${month}-01`);
      return { id: entryId, amount: body.amount, estimated: false };
    });
    res.json({ entry });
  });

  return router;
}
