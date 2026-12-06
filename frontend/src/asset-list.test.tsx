import { render, screen, within } from '@testing-library/react';
import { createRef } from 'react';
import { expect, test, vi } from 'vitest';

import { AssetList } from './asset-list';
import type { Asset } from './asset-model';

// #458 The total and the sparkline next to the name of each type. The rest of the list is checked in assets.test.tsx.

const cash: Asset = {
  id: 1,
  name: 'Bank account',
  type: 'cash',
  currency: 'KRW',
  quantity: null,
  valueKrw: 3_000_000,
  valueForeign: null,
  memo: '',
  depreciation: null,
  prepaid: null,
  hasTrades: false,
  security: null,
  manualPrice: null,
  price: null,
  fx: null,
  currentValueKrw: 3_000_000,
  currentValueForeign: null,
  valueIssue: null,
  costKrw: null,
  profitKrw: null,
  returnPercent: null,
};

const show = (props: Partial<Parameters<typeof AssetList>[0]> = {}) =>
  render(
    <AssetList
      assets={[cash]}
      failed={false}
      onEdit={vi.fn()}
      onDelete={vi.fn()}
      returnFocusRef={createRef()}
      onDeleteOpen={vi.fn()}
      {...props}
    />,
  );

test('a type shows its total and a sparkline that says how it moved', () => {
  show({
    typeTotals: new Map([['cash', 3_000_000]]),
    trends: new Map([
      ['cash', { values: [2_000_000, 3_000_000], first: 2_000_000, last: 3_000_000 }],
    ]),
  });
  const section = screen.getByRole('region', { name: 'Cash (incl. savings)' });
  expect(within(section).getAllByText('₩3,000,000').length).toBeGreaterThan(0);
  expect(within(section).getByRole('img', { name: 'Last 3 months: up 50%' })).toBeInTheDocument();
});

test('without a trend there is a total and no line; without totals the heading stands alone', () => {
  const { unmount } = show({ typeTotals: new Map([['cash', 3_000_000]]) });
  expect(screen.queryByRole('img')).toBeNull();
  unmount();
  show();
  expect(screen.getByRole('heading', { name: 'Cash (incl. savings)' })).toBeInTheDocument();
  expect(screen.queryByRole('img')).toBeNull();
});
