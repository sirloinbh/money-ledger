import { expect, test } from 'vitest';

import { spendingBands, topDay } from './spending-heatmap';

test('the bands come from the days with spending and the top day reaches the last one', () => {
  const amounts = [0, 4_000, 0, 9_000, 12_000, 30_000, 85_000, 0];
  const bands = spendingBands(amounts);
  expect(bands).toEqual([4_000, 9_000, 12_000, 30_000]);
  expect(85_000).toBeGreaterThanOrEqual(bands.at(-1)!);
});

test('equal amounts give fewer levels, and no spending gives one band', () => {
  expect(spendingBands([5_000, 5_000, 5_000])).toEqual([5_000]);
  expect(spendingBands([0, 0])).toEqual([1]);
  expect(spendingBands([])).toEqual([1]);
});

test('the top day is the one with the most spending, the earliest on a tie', () => {
  expect(
    topDay([
      { start: '2026-11-01', expense: 0 },
      { start: '2026-11-02', expense: 500 },
      { start: '2026-11-03', expense: 900 },
      { start: '2026-11-04', expense: 900 },
    ]),
  ).toEqual({ start: '2026-11-03', expense: 900 });
  expect(topDay([{ start: '2026-11-01', expense: 0 }])).toBeUndefined();
});
