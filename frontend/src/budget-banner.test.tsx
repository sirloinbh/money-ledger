import { screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { BudgetBanner } from './budget-banner';
import { renderWithQuery } from './test/query';

const row = (name: string, status: string, over: number | null, percent: string | null) => ({
  categoryId: name.length,
  name,
  hidden: false,
  spent: 0,
  budget: percent === null ? null : 300000,
  budgetMonth: null,
  remaining: 0,
  over,
  percent,
  status,
});
let answer: () => Promise<Response>;
let asked: string[];
const budgets = (...rows: ReturnType<typeof row>[]) => {
  answer = () => Promise.resolve(new Response(JSON.stringify({ month: '2026-12', budgets: rows })));
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-30T15:30:00Z')); // 2026-12-01 in Seoul
  asked = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) => {
      asked.push(url);
      return answer();
    }),
  );
});
afterEach(() => {
  vi.useRealTimers();
});

const show = (linked = false) =>
  renderWithQuery(
    <MemoryRouter>
      <BudgetBanner linked={linked} />
    </MemoryRouter>,
  );

test('names each category that passed or reached its budget this month, in Seoul time', async () => {
  budgets(
    row('식비', 'over', 37500, '112.5'),
    row('Books', 'reached', 0, '100.0'),
    row('Travel', 'within', 0, '99.9'),
    row('Phone', 'unset', null, null),
  );
  show(true);
  const banner = await screen.findByRole('alert');
  expect(banner).toHaveTextContent(
    'December 2026: Food is ₩37,500 over its budget (112.5%). Books has reached its budget (100.0%).',
  );
  expect(banner).not.toHaveTextContent('Travel');
  expect(banner).not.toHaveTextContent('Phone');
  expect(within(banner).getByRole('link', { name: 'See the budgets' })).toHaveAttribute(
    'href',
    '/ledger?month=2026-12',
  );
  expect(asked).toEqual(['/api/ledger/budgets?month=2026-12']);
});

test('on the Ledger page it has no link to itself', async () => {
  budgets(row('Books', 'over', 1, '100.1'));
  show();
  expect(within(await screen.findByRole('alert')).queryByRole('link')).toBeNull();
});

test.each([
  ['no budget is reached', () => budgets(row('Travel', 'within', 0, '99.9'))],
  [
    'the budgets do not load',
    () => {
      answer = () => Promise.resolve(new Response('{"error":"boom"}', { status: 500 }));
    },
  ],
])('shows nothing when %s', async (_name, prepare) => {
  prepare();
  show();
  await vi.waitFor(() => expect(asked).toHaveLength(1));
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(screen.queryByRole('alert')).toBeNull();
});
