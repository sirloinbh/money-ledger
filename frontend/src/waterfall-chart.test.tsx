import { render, screen } from '@testing-library/react';
import { expect, test } from 'vitest';

import { WaterfallChart } from './waterfall-chart';

const flow = {
  income: 3_000_000,
  fixedCosts: 500_000,
  loans: 40_000,
  savings: 300_000,
  otherSpending: 160_000,
  leftOver: 2_000_000,
};

// jsdom has no layout, so the bars themselves are checked in a real browser (docs/changes/457-*.md).
test('the chart is one image that names every step and points at the table', () => {
  render(<WaterfallChart flow={flow} />);
  expect(screen.getByRole('img')).toHaveAccessibleName(
    'Waterfall chart of the month. Income ₩3,000,000, minus fixed costs ₩500,000, loan interest ₩40,000, savings ₩300,000 and other spending ₩160,000, leaves ₩2,000,000. All values are in the table below.',
  );
});

test('an empty month draws nothing instead of failing', () => {
  render(
    <WaterfallChart
      flow={{ income: 0, fixedCosts: 0, loans: 0, savings: 0, otherSpending: 0, leftOver: 0 }}
    />,
  );
  expect(screen.getByText('Nothing to draw yet.')).toBeInTheDocument();
  expect(screen.queryByRole('img')).toBeNull();
});
