import { categoryLabel } from './category-label';

// A category's monthly budget as /api/ledger/budgets answers it (#42), shared by the Ledger section and the banner.

export type Budget = {
  categoryId: number;
  name: string;
  hidden: boolean;
  spent: number;
  budget: number | null;
  /** The month the budget was saved for: this month, or an earlier one it carries on from. */
  budgetMonth: string | null;
  remaining: number | null;
  over: number | null;
  /** Spent as a percentage of the budget with one decimal, from the server: "112.5". */
  percent: string | null;
  /** From the server: reached (exactly the budget) and over are overspending. */
  status: 'unset' | 'within' | 'reached' | 'over';
};
export type Budgets = { month: string; budgets: Budget[] };

export const shownName = (budget: Budget) =>
  budget.hidden ? `${categoryLabel(budget.name)} (hidden)` : categoryLabel(budget.name);
export const overspent = (budget: Budget) =>
  budget.status === 'reached' || budget.status === 'over';
