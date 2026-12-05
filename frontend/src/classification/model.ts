import { type ApiRequest } from '../lib/query';

// #60 Uncategorized entries, bulk classification and keyword rules. Rules match the merchant only and fill
// entries saved without a category; a category the user chose is never replaced (2026-11-05 decisions).

type Kind = 'income' | 'expense';
export type Category = { id: number; kind: Kind; name: string; hidden: boolean };
export type Entry = {
  id: number;
  date: string;
  kind: Kind;
  amount: number;
  merchant: string;
  memo: string;
};
/** #154 A category from how the same merchant was classified before; `from` is that merchant. */
export type Suggestion = {
  entryId: number;
  categoryId: number;
  categoryName: string;
  from: string;
};
export type Rule = {
  id: number;
  keyword: string;
  kind: Kind;
  categoryName: string;
  categoryHidden: boolean;
};

export const kindLabel: Record<Kind, string> = { expense: 'Expense', income: 'Income' };
export const kinds = ['expense', 'income'] as const;
export const checkboxClass = 'size-4 accent-primary';

export type ClassifyResult = {
  classified: number;
  skipped: number;
  rulesAdded: number;
  rulesUpdated: number;
};
export const asRequest = (request: ApiRequest) => request;
