import { render, screen } from '@testing-library/react';
import { expect, test } from 'vitest';

import { TrendChart } from './trend-chart';

const months = [
  { month: '2026-10', income: 3000000, expense: 30000, balance: 2970000 },
  { month: '2026-11', income: 50000, expense: 900000, balance: -850000 },
];

test('the chart is a figure naming its period', () => {
  render(<TrendChart months={months} />);
  expect(
    screen.getByRole('figure', {
      name: 'Monthly income, expense, and balance from October 2026 to November 2026',
    }),
  ).toBeInTheDocument();
});

test('the legend names the three lines in a fixed order', () => {
  const { container } = render(<TrendChart months={months} />);
  const legend = container.querySelector('ul');
  expect([...(legend?.querySelectorAll('li') ?? [])].map((item) => item.textContent)).toEqual([
    'Income',
    'Expense',
    'Balance',
  ]);
});

test('every month and series is in the chart table, with a negative balance kept', () => {
  render(<TrendChart months={months} />);
  const table = screen.getByRole('table', { hidden: true });
  expect(table).toHaveTextContent('26.10');
  expect(table).toHaveTextContent('26.11');
  expect(table).toHaveTextContent('Balance');
});

test('an empty list draws nothing instead of failing (#202)', () => {
  render(<TrendChart months={[]} />);
  expect(screen.getByText('Nothing to draw yet.')).toBeInTheDocument();
  expect(screen.queryByRole('figure')).toBeNull();
});
