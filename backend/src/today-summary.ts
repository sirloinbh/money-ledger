import type { Pool } from 'pg';

type Db = Pick<Pool, 'query'>;

// The `today_summary` tool (project-standards#1312, docs/ai-tools.md): one day's figures for the home screen.
// It returns counts and totals only, never a memo or a merchant.
export type TodayFigures = { expenseCount: number; expense: number; income: number };

const won = (value: number) =>
  `${new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(value)} won`;

export function formatTodaySummary(date: string, f: TodayFigures) {
  const empty = f.expenseCount === 0 && f.income === 0;
  const items: { label: string; value: string }[] = [];
  if (f.expenseCount) items.push({ label: 'Spent', value: won(f.expense) });
  if (f.income) items.push({ label: 'Income', value: won(f.income) });
  return {
    date,
    headline: empty
      ? 'Nothing recorded today'
      : f.expenseCount
        ? `${f.expenseCount} expense${f.expenseCount === 1 ? '' : 's'}, ${won(f.expense)}`
        : `Income ${won(f.income)}`,
    items,
    empty,
    path: '/',
  };
}

export async function todaySummary(db: Db, date: string) {
  const row = (
    await db.query(
      `SELECT COUNT(*) FILTER (WHERE kind = 'expense')::int AS expense_count,
              COALESCE(SUM(amount) FILTER (WHERE kind = 'expense'), 0)::float8 AS expense,
              COALESCE(SUM(amount) FILTER (WHERE kind = 'income'), 0)::float8 AS income
       FROM ledger_entries WHERE entry_date = $1`,
      [date],
    )
  ).rows[0];
  return formatTodaySummary(date, {
    expenseCount: row.expense_count,
    expense: row.expense,
    income: row.income,
  });
}
