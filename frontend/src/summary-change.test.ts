import { expect, test } from 'vitest';

import { changeOf } from './summary-change';

test('more income is good, with the percent of last month', () => {
  expect(changeOf(3_300_000, 3_000_000, true)).toEqual({
    text: '₩300,000 (10%) vs last month',
    direction: 'up',
    tone: 'good',
  });
});

test('more spending is bad and less spending is good', () => {
  expect(changeOf(120, 100, false)).toMatchObject({ direction: 'up', tone: 'bad' });
  expect(changeOf(80, 100, false)).toMatchObject({ direction: 'down', tone: 'good' });
});

test('a month after an empty one has no percent, and no change says so', () => {
  expect(changeOf(500, 0, true).text).toBe('₩500 vs last month');
  expect(changeOf(7, 7, true)).toEqual({
    text: 'Same as last month',
    direction: 'flat',
    tone: 'neutral',
  });
});
