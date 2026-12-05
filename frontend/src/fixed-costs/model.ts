import { withoutThousands, wonFromDigits } from '../format';

// #43 Fixed costs (decisions 2026-11-15). Each item adds one expense entry a month on its day. The app adds the
// due entries when it opens, skipped months included. A variable item (electricity, gas, phone) is added as an
// estimate, the last confirmed amount, which the user confirms here with the actual bill.

export type Category = { id: number; kind: 'income' | 'expense'; name: string; hidden: boolean };
type MonthEntry = { id: number; date: string; amount: number; estimated: boolean };
export type FixedCost = {
  id: number;
  name: string;
  categoryId: number;
  categoryName: string;
  /** No entries are added while the category is hidden. */
  categoryHidden: boolean;
  amount: number;
  variable: boolean;
  dayOfMonth: number;
  startMonth: string;
  active: boolean;
  entry: MonthEntry | null;
};
export type FixedCosts = {
  month: string;
  fixedCosts: FixedCost[];
  totals: { fixed: number; other: number };
};

// korean-ok: the default category names are stored in Korean (migration 002); the presets match by that name
const housing = '주거';
// korean-ok: stored default category name (migration 002)
const leisure = '여가';
// korean-ok: stored default category name (migration 002)
const telecom = '통신';
/**
 * The five items the user keeps, as presets for the form. The category is matched by its default name; when that
 * category was renamed or hidden, the form asks the user to choose one.
 */
export const presets: { name: string; category: string; variable: boolean }[] = [
  { name: 'Rent', category: housing, variable: false },
  { name: 'Date savings account', category: leisure, variable: false },
  { name: 'Electricity', category: housing, variable: true },
  { name: 'Gas', category: housing, variable: true },
  { name: 'Phone', category: telecom, variable: true },
];

/** Digits with optional thousands commas → whole won; undefined when it is not one. */
export function parseWon(text: string) {
  return wonFromDigits(withoutThousands(text));
}

export const dayText = (day: number) => (day >= 29 ? `day ${day} (or the last day)` : `day ${day}`);

export type Draft = {
  name: string;
  categoryId: string;
  amount: string;
  variable: boolean;
  dayOfMonth: string;
  startMonth: string;
};

export type SaveBody = {
  name: string;
  categoryId: number;
  amount: number;
  variable: boolean;
  dayOfMonth: number;
  startMonth?: string;
};
