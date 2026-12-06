import { Router } from 'express';
import type { Pool } from 'pg';
import { z } from 'zod/v4';

import { onlyRow } from '../data/rows.js';
import { won } from '../money.js';
import { monthField } from './month.js';

// #40 One month of the ledger: income, expense, the balance between them and the expense by category.
// Sums and shares are computed in SQL (numeric), never with JavaScript floats.

export const monthQuery = z.object({ month: monthField('the month') });

type Row = {
  income: string;
  expense: string;
  balance: string;
  fixed_costs: string;
  loan_interest: string;
  savings: string;
  previous_income: string;
  previous_expense: string;
  categories: {
    category_id: number | null;
    name: string | null;
    hidden: boolean | null;
    amount: string;
    share: string;
  }[];
};

// One statement, so the totals and the category rows come from the same snapshot: an entry saved meanwhile is
// in both or in neither. The month runs from its first day up to (not including) the first of the next month.
// Expense by category: uncategorized entries are one row (category NULL). The share is a percentage of the
// month's expense with one decimal, 0 when that expense is 0. Amounts go out as text, exact.
const summarySql = `
  WITH m AS (
    SELECT e.kind, e.amount, e.category_id FROM ledger_entry_parts e
    WHERE e.entry_date >= $1::date AND e.entry_date < ($1::date + interval '1 month')
  ),
  totals AS (
    SELECT coalesce(sum(amount) FILTER (WHERE kind = 'income'), 0) AS income,
           coalesce(sum(amount) FILTER (WHERE kind = 'expense'), 0) AS expense
    FROM m
  ),
  -- #457 Where the month's money went: the expense entries that fixed costs and loans added (the loan's interest),
  -- and the savings deposits (kind transfer, not spending). Entries the user later deleted are not counted.
  fixed AS (
    SELECT coalesce(sum(e.amount), 0) AS amount
    FROM ledger_fixed_cost_runs r JOIN ledger_entries e ON e.id = r.entry_id
    WHERE e.kind = 'expense' AND e.entry_date >= $1::date AND e.entry_date < ($1::date + interval '1 month')
  ),
  loan AS (
    SELECT coalesce(sum(e.amount), 0) AS amount
    FROM ledger_loan_runs r JOIN ledger_entries e ON e.id = r.entry_id
    WHERE e.kind = 'expense' AND e.entry_date >= $1::date AND e.entry_date < ($1::date + interval '1 month')
  ),
  saved AS (
    SELECT coalesce(sum(e.amount), 0) AS amount FROM ledger_entries e
    WHERE e.kind = 'transfer' AND e.entry_date >= $1::date AND e.entry_date < ($1::date + interval '1 month')
  ),
  -- #457 The month before, for the change shown on the cards.
  before AS (
    SELECT coalesce(sum(e.amount) FILTER (WHERE e.kind = 'income'), 0) AS income,
           coalesce(sum(e.amount) FILTER (WHERE e.kind = 'expense'), 0) AS expense
    FROM ledger_entry_parts e
    WHERE e.entry_date >= ($1::date - interval '1 month') AND e.entry_date < $1::date
  ),
  by_category AS (
    SELECT m.category_id, c.name, c.hidden, sum(m.amount) AS amount
    FROM m LEFT JOIN ledger_categories c ON c.id = m.category_id
    WHERE m.kind = 'expense'
    GROUP BY m.category_id, c.name, c.hidden
  )
  SELECT t.income::text AS income, t.expense::text AS expense, (t.income - t.expense)::text AS balance,
    (SELECT amount FROM fixed)::text AS fixed_costs, (SELECT amount FROM loan)::text AS loan_interest,
    (SELECT amount FROM saved)::text AS savings,
    (SELECT income FROM before)::text AS previous_income, (SELECT expense FROM before)::text AS previous_expense,
    coalesce(
      (SELECT json_agg(json_build_object(
          'category_id', b.category_id, 'name', b.name, 'hidden', b.hidden, 'amount', b.amount::text,
          'share', round(coalesce(b.amount * 100 / nullif(t.expense, 0), 0), 1)::text)
        ORDER BY b.amount DESC, b.name NULLS LAST)
       FROM by_category b),
      '[]'::json) AS categories
  FROM totals t`;

/**
 * The month as a waterfall: the income, minus fixed costs, loan interest, savings and the other spending, leaves
 * `leftOver`. Savings are not spending, so `leftOver` is the balance minus the savings. Other spending is what the
 * fixed costs and loans did not add; it is never negative.
 */
export function flowOf(
  row: Pick<Row, 'income' | 'expense' | 'fixed_costs' | 'loan_interest' | 'savings'>,
) {
  const income = won(row.income);
  const fixedCosts = won(row.fixed_costs);
  const loans = won(row.loan_interest);
  const savings = won(row.savings);
  const otherSpending = Math.max(0, won(row.expense) - fixedCosts - loans);
  return {
    income,
    fixedCosts,
    loans,
    savings,
    otherSpending,
    leftOver: income - fixedCosts - loans - savings - otherSpending,
  };
}

export function summaryRouter(pool: Pool) {
  const router = Router();

  router.get('/', async (req, res) => {
    const { month } = monthQuery.parse(req.query);
    const { rows } = await pool.query<Row>(summarySql, [`${month}-01`]);
    const row = onlyRow(rows);
    res.json({
      month,
      income: won(row.income),
      expense: won(row.expense),
      balance: won(row.balance),
      flow: flowOf(row),
      previous: {
        income: won(row.previous_income),
        expense: won(row.previous_expense),
        balance: won(row.previous_income) - won(row.previous_expense),
      },
      categories: row.categories.map((category) => ({
        categoryId: category.category_id,
        name: category.name ?? 'Uncategorized',
        hidden: category.hidden ?? false,
        amount: won(category.amount),
        // A decimal string, e.g. "35.2": shown as text, not recomputed in the browser.
        share: category.share,
      })),
    });
  });

  return router;
}
