import { describe, expect, test } from 'vitest';

import {
  type Category,
  categoryChoice,
  dayBefore,
  draftFromEntry,
  entryLabel,
  groupByDay,
  maskAmount,
  parseAmount,
  recentCategories,
  unmaskAmount,
} from './entry-model';

// #190 The entries screen's pure helpers, checked without rendering.

test('parseAmount takes whole won with or without separators and nothing else', () => {
  expect(parseAmount('12,500')).toBe(12500);
  expect(parseAmount(' 0 ')).toBe(0);
  expect(parseAmount('-1')).toBeUndefined();
  expect(parseAmount('1.5')).toBeUndefined();
  expect(parseAmount('12a')).toBeUndefined();
  expect(parseAmount('')).toBeUndefined();
  expect(parseAmount('99999999999999999')).toBeUndefined();
  // #109 #186 The one won cap, the same as the server's.
  expect(parseAmount('1,000,000,000,000')).toBe(1_000_000_000_000);
  expect(parseAmount('1000000000001')).toBeUndefined();
});

test('draftFromEntry and entryLabel show an uncategorized entry as such', () => {
  const entry = {
    id: 1,
    date: '2026-11-05',
    kind: 'expense' as const,
    amount: 12500,
    categoryId: null,
    categoryName: null,
    merchant: 'Cafe',
    memo: '',
    paymentMethod: 'cash' as const,
    splits: [],
  };
  expect(draftFromEntry(entry)).toEqual({
    date: '2026-11-05',
    kind: 'expense',
    amount: '12500',
    categoryId: '',
    merchant: 'Cafe',
    memo: '',
    paymentMethod: 'cash',
    splits: [],
  });
  expect(entryLabel(entry)).toBe('2026-11-05 Uncategorized ₩12,500');
});

describe('categoryChoice', () => {
  const categories: Category[] = [
    { id: 1, kind: 'expense', name: 'Food', hidden: false },
    { id: 2, kind: 'expense', name: 'Old', hidden: true },
    { id: 3, kind: 'income', name: 'Salary', hidden: false },
  ];

  test('offers visible categories of the kind, plus the hidden one the edited entry has', () => {
    const ids = (edited: number | null | undefined) =>
      categoryChoice(categories, true, { kind: 'expense', categoryId: '' }, edited).choices.map(
        (category) => category.id,
      );
    expect(ids(undefined)).toEqual([1]);
    expect(ids(2)).toEqual([1, 2]);
  });

  test('a choice no longer offered is stale and sent as none, but only once the categories are loaded', () => {
    expect(
      categoryChoice(categories, true, { kind: 'expense', categoryId: '2' }, undefined),
    ).toMatchObject({ stale: true, categoryId: '' });
    expect(
      categoryChoice(categories, true, { kind: 'income', categoryId: '1' }, undefined),
    ).toMatchObject({ stale: true, categoryId: '' });
    expect(
      categoryChoice([], false, { kind: 'expense', categoryId: '2' }, undefined),
    ).toMatchObject({ stale: false, categoryId: '2' });
    expect(
      categoryChoice(categories, true, { kind: 'expense', categoryId: '1' }, undefined),
    ).toMatchObject({ stale: false, categoryId: '1' });
  });
});

describe('amount mask, day before and recent categories (#454)', () => {
  test('maskAmount groups digits and leaves other text alone', () => {
    expect(maskAmount('')).toBe('');
    expect(maskAmount('999')).toBe('999');
    expect(maskAmount('12000')).toBe('12,000');
    expect(maskAmount('1,234,5')).toBe('12,345');
    expect(maskAmount('1000000')).toBe('1,000,000');
    expect(maskAmount('1.5')).toBe('1.5');
    expect(maskAmount('abc')).toBe('abc');
    expect(maskAmount('-5')).toBe('-5');
  });

  test('unmaskAmount keeps digits only for digit text, and parseAmount reads both forms', () => {
    expect(unmaskAmount('12,000')).toBe('12000');
    expect(unmaskAmount('1.5')).toBe('1.5');
    expect(parseAmount(unmaskAmount('12,000'))).toBe(12000);
    expect(parseAmount('12,000')).toBe(12000);
  });

  test('dayBefore crosses month and year ends', () => {
    expect(dayBefore('2026-11-03')).toBe('2026-11-02');
    expect(dayBefore('2026-03-01')).toBe('2026-02-28');
    expect(dayBefore('2026-01-01')).toBe('2025-12-31');
  });

  test('recentCategories keeps the newest distinct visible categories, at most five', () => {
    const choices: Category[] = [1, 2, 3, 4, 5, 6, 7].map((id) => ({
      id,
      kind: 'expense',
      name: `Category ${id}`,
      hidden: id === 2,
    }));
    const entries = [3, 3, 2, null, 1, 99, 4, 5, 6, 7].map((categoryId) => ({ categoryId }));
    expect(recentCategories(entries, choices).map((category) => category.id)).toEqual([
      3, 1, 4, 5, 6,
    ]);
    expect(recentCategories(entries, choices, 2).map((category) => category.id)).toEqual([3, 1]);
    expect(recentCategories([], choices)).toEqual([]);
  });
});

describe('groupByDay (#455)', () => {
  const row = (id: number, date: string, kind: 'income' | 'expense' | 'transfer', amount: number) =>
    ({ id, date, kind, amount }) as Parameters<typeof groupByDay>[0][number];

  test('groups by date in first-seen order and totals income and spending, not transfers', () => {
    const groups = groupByDay([
      row(1, '2026-11-02', 'expense', 100),
      row(2, '2026-11-02', 'income', 500),
      row(3, '2026-11-02', 'transfer', 900),
      row(4, '2026-11-01', 'expense', 50),
    ]);
    expect(
      groups.map((group) => [group.date, group.income, group.expense, group.entries.length]),
    ).toEqual([
      ['2026-11-02', 500, 100, 3],
      ['2026-11-01', 0, 50, 1],
    ]);
  });

  test('an empty list has no groups', () => {
    expect(groupByDay([])).toEqual([]);
  });
});
