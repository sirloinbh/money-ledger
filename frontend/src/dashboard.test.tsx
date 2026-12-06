import { fireEvent, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import type * as Dashboard from './dashboard';
import { must } from './test/must';
import { renderWithQuery } from './test/query';
import { unexpectedRequest } from './test/unexpected';

type Answer = () => Promise<Response>;
let answers: Record<string, Answer>;
let calls: string[];
// Imported afresh for each test (#182): the page saves today's net worth and the reports once per page load
// with module-level promises, so a shared module would send those POSTs in the first test only.
let DashboardPage: typeof Dashboard.DashboardPage;

const json = (body: unknown, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(body), { status }));
const fail = () => json({ error: 'boom' }, 500);

const summary = { month: '2026-11', income: 3_000_000, expense: 1_250_000, balance: 1_750_000 };
const snapshots = [
  { date: '2026-11-15', assetsKrw: 50_000_000, debtsKrw: 0, netKrw: 50_000_000, uncounted: 0 },
  {
    date: '2026-11-16',
    assetsKrw: 52_000_000,
    debtsKrw: 2_000_000,
    netKrw: 50_000_000,
    uncounted: 1,
  },
];
const holdings = {
  summary: { cashKrw: 4_000_000, totalKrw: 10_500_000, profitKrw: 500_000, returnPct: '5.00' },
  holdings: [],
};

const normal = (): Record<string, Answer> => ({
  'GET /api/ledger/summary?month=2026-11': () => json({ ...summary, categories: [] }),
  'POST /api/portfolio/net-worth': () => json({ snapshot: snapshots[1] }),
  'GET /api/portfolio/net-worth?latest=true': () =>
    json({ today: '2026-11-16', snapshots: snapshots.slice(-1) }),
  'GET /api/mock/accounts': () => json({ account: { id: 7 }, closedAccounts: [] }),
  'GET /api/mock/accounts/7/holdings': () => json(holdings),
  'GET /api/ledger/periods?from=2026-11-01&unit=day&count=30': () =>
    json({
      unit: 'day',
      periods: Array.from({ length: 30 }, (_, i) => {
        const day = String(i + 1).padStart(2, '0');
        const expense = i === 9 ? 80_000 : i % 3 === 0 ? 10_000 : 0;
        return {
          start: `2026-11-${day}`,
          end: `2026-11-${day}`,
          income: 0,
          expense,
          balance: -expense,
        };
      }),
    }),
  'POST /api/ledger/fixed-costs/generate': () => json({ added: 0 }),
  'POST /api/reports/generate': () => json({ created: [] }),
  'GET /api/reports': () => json({ reports: [] }),
});

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-16T03:00:00Z'));
  answers = normal();
  calls = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init: RequestInit = {}) => {
      const method = init.method ?? 'GET';
      const call = `${method} ${url}`;
      calls.push(call);
      // A request the test does not list fails the test (#183), not the card.
      const answer = answers[call];
      return answer ? answer() : unexpectedRequest(method, url);
    }),
  );
  vi.resetModules();
  ({ DashboardPage } = await import('./dashboard'));
});

afterEach(() => {
  vi.useRealTimers();
});

const show = () =>
  renderWithQuery(
    <MemoryRouter>
      <DashboardPage health={{ state: 'ok', today: '2026-11-16' }} />
    </MemoryRouter>,
  );

const card = (name: string) => screen.getByRole('region', { name });
const value = (region: HTMLElement, label: string) =>
  within(region).getByText(label, { selector: 'dt' }).nextElementSibling?.textContent;

test('each card shows its area, the same values as its page, and a link to it', async () => {
  show();
  // Opening saves today's net worth and the finished reports before reading them.
  await vi.waitFor(() =>
    expect(calls).toEqual(
      expect.arrayContaining([
        'POST /api/portfolio/net-worth',
        'GET /api/portfolio/net-worth?latest=true',
        'POST /api/reports/generate',
      ]),
    ),
  );
  expect(calls.indexOf('POST /api/portfolio/net-worth')).toBeLessThan(
    calls.indexOf('GET /api/portfolio/net-worth?latest=true'),
  );
  const ledger = card('This month');
  expect(await within(ledger).findByText('₩3,000,000')).toBeInTheDocument();
  expect(value(ledger, 'Expense')).toBe('₩1,250,000');
  expect(value(ledger, 'Balance')).toBe('₩1,750,000');
  expect(within(ledger).getByRole('link', { name: 'Open the ledger' })).toHaveAttribute(
    'href',
    '/ledger?month=2026-11',
  );

  const netWorth = card('Net worth');
  expect(await within(netWorth).findByText('Saved on Nov 16, 2026')).toBeInTheDocument();
  expect(value(netWorth, 'Net worth')).toBe('₩50,000,000');
  expect(value(netWorth, 'Liabilities')).toBe('₩2,000,000');
  expect(
    within(netWorth).getByText(
      '1 item without a value (no price, exchange rate, or valuation) is left out.',
    ),
  ).toBeInTheDocument();
  expect(within(netWorth).getByRole('link')).toHaveAttribute('href', '/portfolio');

  // Mock money stays in its own card.
  const mock = card('Mock trading');
  expect(await within(mock).findByText('₩10,500,000')).toBeInTheDocument();
  expect(value(mock, 'Gain/loss')).toBe('+₩500,000');
  expect(value(mock, 'Return')).toBe('+5%');
  expect(within(mock).getByRole('link')).toHaveAttribute('href', '/mock-trading');
});

test('a card that fails leaves the others shown, and its retry loads it', async () => {
  answers['GET /api/portfolio/net-worth?latest=true'] = fail;
  show();
  const netWorth = card('Net worth');
  expect(await within(netWorth).findByText('Could not load this card.')).toBeInTheDocument();
  expect(await within(card('This month')).findByText('₩3,000,000')).toBeInTheDocument();
  expect(await within(card('Mock trading')).findByText('₩10,500,000')).toBeInTheDocument();

  answers['GET /api/portfolio/net-worth?latest=true'] = must(
    normal()['GET /api/portfolio/net-worth?latest=true'],
  );
  fireEvent.click(within(netWorth).getByRole('button', { name: 'Retry loading Net worth' }));
  expect(await within(netWorth).findByText('Saved on Nov 16, 2026')).toBeInTheDocument();
});

test('areas without data say so', async () => {
  answers['GET /api/ledger/summary?month=2026-11'] = () =>
    json({ month: '2026-11', income: 0, expense: 0, balance: 0, categories: [] });
  answers['GET /api/portfolio/net-worth?latest=true'] = () =>
    json({ today: '2026-11-16', snapshots: [] });
  answers['GET /api/mock/accounts'] = () => json({ account: null, closedAccounts: [] });
  show();
  expect(
    await screen.findByText('No income or spending recorded this month yet.'),
  ).toBeInTheDocument();
  expect(await screen.findByText(/No net worth saved yet/)).toBeInTheDocument();
  expect(await screen.findByText(/No mock account yet/)).toBeInTheDocument();
});

test('the month is Seoul time: 15:30 UTC on Nov 30 is already December', async () => {
  vi.setSystemTime(new Date('2026-11-30T15:30:00Z'));
  answers['GET /api/ledger/summary?month=2026-12'] = must(
    answers['GET /api/ledger/summary?month=2026-11'],
  );
  answers['GET /api/ledger/periods?from=2026-12-01&unit=day&count=31'] = () =>
    json({ unit: 'day', periods: [] });
  show();
  const ledger = card('This month');
  expect(within(ledger).getByText('Income and spending in December 2026')).toBeInTheDocument();
  expect(await within(ledger).findByText('₩3,000,000')).toBeInTheDocument();
  expect(within(ledger).getByRole('link')).toHaveAttribute('href', '/ledger?month=2026-12');
});

test('mock values: a loss is signed, values without a price show -, and a failed holdings request retries', async () => {
  answers['GET /api/mock/accounts/7/holdings'] = fail;
  show();
  const mock = card('Mock trading');
  expect(await within(mock).findByText('Could not load this card.')).toBeInTheDocument();
  answers['GET /api/mock/accounts/7/holdings'] = () =>
    json({
      summary: { cashKrw: 0, totalKrw: null, profitKrw: -250_000, returnPct: '-2.50' },
      holdings: [],
    });
  fireEvent.click(within(mock).getByRole('button', { name: 'Retry loading Mock trading' }));
  expect(await within(mock).findByText('-₩250,000')).toBeInTheDocument();
  expect(value(mock, 'Total assets')).toBe('-');
  expect(value(mock, 'Return')).toBe('-2.5%');
});

test('new spending reports are announced with links until they are opened (#62)', async () => {
  const report = (
    id: number,
    period: string,
    startDate: string,
    endDate: string,
    seen: boolean,
  ) => ({
    id,
    period,
    startDate,
    endDate,
    madeOn: '2026-11-16',
    updatedOn: null,
    seen,
    total: 56500,
  });
  answers['GET /api/reports'] = () =>
    json({
      reports: [
        report(3, 'week', '2026-11-08', '2026-11-14', false),
        report(2, 'month', '2026-10-01', '2026-10-31', false),
        report(1, 'week', '2026-11-01', '2026-11-07', true),
      ],
    });
  show();
  const notice = (await screen.findByRole('heading', { name: 'New spending reports' })).closest(
    'section',
  ) as HTMLElement;
  const links = within(notice).getAllByRole('link');
  expect(links.map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
    ['Week of Nov 8 – Nov 14, 2026', '/reports/3'],
    ['October 2026', '/reports/2'],
  ]);
  expect(notice).toHaveTextContent('· spent ₩56,500');
});

test('no notice when every report was opened', async () => {
  show();
  expect(await within(card('This month')).findByText('₩3,000,000')).toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: /New spending report/ })).toBeNull();
});

test('the month is a heatmap whose busiest day is named and whose days open the Day log (#459)', async () => {
  show();
  expect(await screen.findByText('Highest spending: 2026-11-10, ₩80,000.')).toBeTruthy();
  const heatmap = await screen.findByRole('region', { name: 'Daily spending this month' });
  expect(within(heatmap).getAllByRole('button').length).toBe(30);
  expect(within(heatmap).getByRole('button', { name: /80000 KRW/ })).toBeTruthy();
});
