import { MAX_WON_TEXT } from '../../shared/contract';
import { categoryLabel } from './category-label';
import type { FilterCategory, Kind } from './entry-filters-state';
import { formatWon, wonFromDigits } from './format';
import { serviceToday } from './lib/format';

// #190 The entries screen's types and pure helpers, kept apart from the components so they can be unit-tested.

export type Category = FilterCategory;
export type PaymentMethod = 'credit_card' | 'debit_card' | 'cash';
export const paymentMethodLabel: Record<PaymentMethod, string> = {
  credit_card: 'Credit card',
  debit_card: 'Debit card',
  cash: 'Cash',
};
/** #390 A savings deposit is a `transfer`: neither income nor spending, and it is written by its account. */
type EntryKind = Kind | 'transfer';
export type Entry = {
  id: number;
  date: string;
  kind: EntryKind;
  amount: number;
  categoryId: number | null;
  categoryName: string | null;
  merchant: string;
  memo: string;
  /** #296 Null: unknown. */
  paymentMethod: PaymentMethod | null;
  /** #292 The parts of a split payment (they add up to the amount); empty when it is not split. */
  splits: { categoryId: number; categoryName: string; amount: number }[];
};
/** One part of a split in the form: the category id and the amount as typed. */
export type DraftPart = { categoryId: string; amount: string };
export type Draft = {
  date: string;
  kind: Kind;
  amount: string;
  categoryId: string;
  merchant: string;
  memo: string;
  /** '' is unknown. */
  paymentMethod: PaymentMethod | '';
  /** #292 Empty: not split. */
  splits: DraftPart[];
};

export const entriesPath = '/api/ledger/entries';
export const pageSize = 50;
/** One loaded page of the list, with the query it answers. */
export type Listing = { query: string; entries: Entry[]; total: number };

export const emptyDraft = (): Draft => ({
  date: serviceToday(),
  kind: 'expense',
  amount: '',
  categoryId: '',
  merchant: '',
  memo: '',
  paymentMethod: '',
  splits: [],
});

/** Whether two drafts hold the same values (#583: a changed draft is not dropped without asking). */
export const sameDraft = (a: Draft, b: Draft) => JSON.stringify(a) === JSON.stringify(b);

/** The form draft for editing an entry. */
export const draftFromEntry = (entry: Entry): Draft => ({
  date: entry.date,
  // A transfer is not edited here (the list has no Edit for it), so the draft never carries it.
  kind: entry.kind === 'transfer' ? 'expense' : entry.kind,
  amount: String(entry.amount),
  categoryId: entry.categoryId === null ? '' : String(entry.categoryId),
  merchant: entry.merchant,
  memo: entry.memo,
  paymentMethod: entry.paymentMethod ?? '',
  splits: (entry.splits ?? []).map((part) => ({
    categoryId: String(part.categoryId),
    amount: String(part.amount),
  })),
});

/**
 * The parts of a split draft for the server, or the message that says what is wrong. Each part needs a category and
 * a whole-won amount of 1 or more, and the parts must add up to the payment (`total`).
 */
export function partsFromDraft(parts: DraftPart[], total: number) {
  const out: { categoryId: number; amount: number }[] = [];
  for (const [index, part] of parts.entries()) {
    const amount = parseAmount(part.amount);
    if (!part.categoryId) return { error: `Choose a category for part ${index + 1}` };
    if (amount === undefined || amount < 1) {
      return { error: `Enter an amount of ₩1 or more for part ${index + 1}` };
    }
    out.push({ categoryId: Number(part.categoryId), amount });
  }
  if (new Set(out.map((part) => part.categoryId)).size !== out.length) {
    return { error: 'Use each category once. Add the amounts of the same category together' };
  }
  const sum = out.reduce((acc, part) => acc + part.amount, 0);
  if (sum !== total) {
    return {
      error: `The parts add up to ${formatWon(sum)} but the payment is ${formatWon(total)}`,
    };
  }
  return { parts: out };
}

/**
 * The request body that saves the draft, or the message (and the field) that says what to fix. `choice` is the draft's
 * `categoryChoice`. The entry screen and the share page both send this, so neither can drop a field (#580).
 */
export function entryRequest(draft: Draft, choice: { stale: boolean; categoryId: string }) {
  const amount = parseAmount(draft.amount);
  if (amount === undefined) {
    return {
      error: `Enter the amount as a whole number of won, from 0 to ${MAX_WON_TEXT}`,
      field: 'amount' as const,
    };
  }
  const expense = draft.kind === 'expense';
  const split = expense && draft.splits.length > 0;
  const checked = split ? partsFromDraft(draft.splits, amount) : { parts: null, error: undefined };
  if (checked.error !== undefined) return { error: checked.error };
  // The parts of a split carry their own categories.
  if (choice.stale && !split) {
    return {
      error: 'The chosen category cannot be used. Choose a category again',
      field: 'category' as const,
    };
  }
  return {
    body: {
      date: draft.date,
      kind: draft.kind,
      amount,
      // Empty is Uncategorized: the server fills it from a matching keyword rule, if any.
      categoryId: choice.categoryId ? Number(choice.categoryId) : null,
      merchant: draft.merchant,
      memo: draft.memo,
      // Only an expense has one; "not set" is sent as null so an edit can clear it.
      paymentMethod: expense && draft.paymentMethod ? draft.paymentMethod : null,
      // #292 The parts of a split payment; null undoes a split.
      splits: checked.parts,
    },
  };
}

/** "12,500" or "12500" → 12500; anything else (sign, decimals, letters) → undefined. */
export function parseAmount(text: string) {
  return wonFromDigits(text.replaceAll(',', '').trim());
}

/** The amount as typed, with thousands separators while it is only digits and commas ("12000" → "12,000"). */
export function maskAmount(text: string) {
  if (!/^[\d,]*$/.test(text)) return text;
  return text.replaceAll(',', '').replace(/\B(?=(\d{3})+$)/g, ',');
}

/** What the draft keeps of typed text: digits only when it is digits and commas, otherwise the text as typed. */
export const unmaskAmount = (text: string) =>
  /^[\d,]*$/.test(text) ? text.replaceAll(',', '') : text;

/** The day before `day` (`YYYY-MM-DD`). */
export function dayBefore(day: string) {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
}

/** The merchants of `entries`, each once, in the order they come (#361). */
export const merchantsOf = (entries: readonly { merchant: string }[]) => [
  ...new Set(entries.map((entry) => entry.merchant).filter(Boolean)),
];

/** Up to `limit` visible categories among `choices` used by the newest entries (newest first), most recent first. */
export function recentCategories(
  entries: readonly { categoryId: number | null }[],
  choices: readonly Category[],
  limit = 5,
) {
  const out: Category[] = [];
  for (const entry of entries) {
    if (out.length >= limit) break;
    const found = choices.find((choice) => choice.id === entry.categoryId && !choice.hidden);
    if (found && !out.includes(found)) out.push(found);
  }
  return out;
}

/**
 * The categories the form offers and whether the chosen one is stale. Offered: the visible categories of the
 * draft's kind, plus the hidden one an edited entry already has. A chosen category that is no longer offered
 * (hidden meanwhile) must be chosen again: saving it as Uncategorized without a word would drop the user's
 * choice. Judged only once the categories are loaded, so a slow or failed load does not flag every choice.
 */
export function categoryChoice(
  categories: Category[],
  loaded: boolean,
  draft: Pick<Draft, 'kind' | 'categoryId'>,
  editedCategoryId: number | null | undefined,
) {
  const choices = categories.filter(
    (category) =>
      category.kind === draft.kind && (!category.hidden || category.id === editedCategoryId),
  );
  const stale =
    loaded &&
    draft.categoryId !== '' &&
    !choices.some((category) => String(category.id) === draft.categoryId);
  return { choices, stale, categoryId: stale ? '' : draft.categoryId };
}

/** "2026-11-05 Food ₩12,500": names a row in button labels and the delete dialog. */
export const entryLabel = (entry: Entry) =>
  `${entry.date} ${entry.kind === 'transfer' ? 'Savings deposit' : entry.categoryName ? categoryLabel(entry.categoryName) : 'Uncategorized'} ${formatWon(entry.amount)}`;

/** #455 The entries of one day with that day's income and spending (a transfer counts as neither). */
export type DayGroup = { date: string; income: number; expense: number; entries: Entry[] };

/** Groups the list by date, in the order the dates first appear (the list is newest first). */
export function groupByDay(entries: readonly Entry[]): DayGroup[] {
  const groups = new Map<string, DayGroup>();
  for (const entry of entries) {
    const group = groups.get(entry.date) ?? {
      date: entry.date,
      income: 0,
      expense: 0,
      entries: [],
    };
    group.entries.push(entry);
    if (entry.kind === 'income') group.income += entry.amount;
    else if (entry.kind === 'expense') group.expense += entry.amount;
    groups.set(entry.date, group);
  }
  return [...groups.values()];
}
