import { render, screen, within } from '@testing-library/react';
import { expect, test } from 'vitest';

import { AssetAllocationChart } from './asset-allocation-chart';

// #202 The chart itself (the card is in asset-allocation.test.tsx).

const bars = [
  { key: 'cash', name: 'Cash', amountKrw: 3_000_000, share: '75.0', value: 75 },
  { key: 'stock', name: 'Stocks', amountKrw: 1_000_000, share: '25.0', value: 25 },
];

test('the donut names its largest slice and lists every slice as text (#458)', () => {
  render(<AssetAllocationChart title="By type" bars={bars} />);
  expect(screen.getByText('Largest:', { exact: false })).toHaveTextContent(
    'Largest: Cash ₩3,000,000 (75.0%)',
  );
  const figure = screen.getByRole('figure', { name: 'By type asset allocation' });
  const items = within(figure).getAllByRole('listitem');
  expect(items.map((item) => item.textContent)).toEqual([
    'Cash₩3,000,000 (75%)',
    'Stocks₩1,000,000 (25%)',
  ]);
  // The total is in the middle of the ring.
  expect(figure).toHaveTextContent('₩4,000,000');
});

test('an amount too large to show exactly stays out of the ring and is noted', () => {
  render(
    <AssetAllocationChart
      title="By type"
      bars={[{ key: 'x', name: 'Huge', amountKrw: null, share: '60.0', value: 60 }, ...bars]}
    />,
  );
  expect(screen.getByText('Largest:', { exact: false })).toHaveTextContent(
    'Huge Amount too large to show (60.0%)',
  );
});

test('an empty list draws nothing instead of failing', () => {
  render(<AssetAllocationChart title="By type" bars={[]} />);
  expect(screen.getByText('Nothing to draw yet.')).toBeInTheDocument();
  expect(screen.queryByRole('figure')).toBeNull();
});
