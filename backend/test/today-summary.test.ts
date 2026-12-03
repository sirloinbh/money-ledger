import assert from 'node:assert/strict';
import { test } from 'node:test';

import { formatTodaySummary } from '../src/today-summary.js';

test('today_summary: nothing recorded', () => {
  const s = formatTodaySummary('2026-12-03', { expenseCount: 0, expense: 0, income: 0 });
  assert.deepEqual(s, {
    date: '2026-12-03',
    headline: 'Nothing recorded today',
    items: [],
    empty: true,
    path: '/',
  });
});

test('today_summary: spending and income', () => {
  const s = formatTodaySummary('2026-12-03', { expenseCount: 2, expense: 21500, income: 3000000 });
  assert.equal(s.headline, '2 expenses, 21,500 won');
  assert.deepEqual(s.items, [
    { label: 'Spent', value: '21,500 won' },
    { label: 'Income', value: '3,000,000 won' },
  ]);
  assert.equal(s.empty, false);
});
