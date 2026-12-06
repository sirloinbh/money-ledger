import { expect, test } from 'vitest';

import { trendLabel, trendsOf } from './type-trends';

test('each type gets its values over the saved days that have it, and one day is no line', () => {
  const trends = trendsOf([
    { types: { cash: 100, stock: 50 } },
    { types: {} },
    { types: { cash: 120 } },
    {},
  ]);
  expect([...trends.keys()]).toEqual(['cash']);
  expect(trends.get('cash')).toEqual({ values: [100, 120], first: 100, last: 120 });
});

test('the label says the direction and the percent in words', () => {
  expect(trendLabel({ values: [], first: 100, last: 112 })).toBe('Last 3 months: up 12%');
  expect(trendLabel({ values: [], first: 100, last: 80 })).toBe('Last 3 months: down 20%');
  expect(trendLabel({ values: [], first: 0, last: 5 })).toBe('Last 3 months: up from zero');
  expect(trendLabel({ values: [], first: 7, last: 7 })).toBe('Last 3 months: no change');
});
