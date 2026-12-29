import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeAll, expect, test, vi } from 'vitest';

import { App } from './app';
import { preloadPages } from './pages';
import { findLive } from './test/live';
import { fullMenu } from './test/nav';
import { testQueryClient } from './test/query';
import { unexpectedRequest } from './test/unexpected';

// The pages are lazy chunks (#450); load them once so each test sees a page the moment it navigates.
beforeAll(async () => {
  await preloadPages();
}, 60_000);

// Every list (categories, entries, assets, trend months, budgets, fixed costs, reports) is empty and there is no
// mock account. One body serves every listed request; each screen reads only its own keys.
const empty = {
  categories: [],
  entries: [],
  months: [],
  snapshots: [],
  budgets: [],
  suggestions: [],
  rules: [],
  fixedCosts: [],
  goals: [],
  added: 0,
  assets: [],
  years: [2026],
  income: [],
  incomeTotals: {
    dividendKrw: 0,
    interestKrw: 0,
    financialIncomeKrw: 0,
    taxWithheldKrw: 0,
    overLine: false,
  },
  gains: { overseasKrw: 0, domesticKrw: 0, otherKrw: 0, sales: [] },
  overseasTax: { gainKrw: 0, deductionKrw: 0, taxableKrw: 0, percent: 22, estimateKrw: 0 },
  totals: { assetsKrw: 0, debtsKrw: 0, netKrw: 0, uncounted: 0, fixed: 0, other: 0 },
  account: null,
  closedAccounts: [],
  reports: [],
  payslips: [],
  created: [],
};

// The requests the pages make, by method and path (the query depends on today's date).
const answered = new Set([
  'GET /api/goals',
  'GET /api/kakao/status',
  'GET /api/ledger/budgets',
  'GET /api/ledger/categories',
  'GET /api/ledger/entries',
  'GET /api/ledger/entries/suggestions',
  'GET /api/ledger/fixed-costs',
  'GET /api/ledger/loans',
  'GET /api/ledger/savings',
  'GET /api/ledger/payslips',
  'GET /api/ledger/settlements',
  'GET /api/ledger/periods',
  'POST /api/ledger/fixed-costs/generate',
  'GET /api/ledger/recurring',
  'GET /api/ledger/rules',
  'GET /api/ledger/summary',
  'GET /api/ledger/tax/card-deduction',
  'GET /api/ledger/trend',
  'GET /api/mock/accounts',
  'GET /api/picks',
  'GET /api/portfolio/assets',
  'GET /api/portfolio/income',
  'GET /api/portfolio/net-worth',
  'POST /api/portfolio/net-worth',
  'GET /api/reports',
  'POST /api/reports/generate',
]);

// /api/health answers with `body`; any request not listed above fails the test (#183).
const health = (body: object, status = 200) =>
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init: RequestInit = {}) => {
      const method = init.method ?? 'GET';
      if (url === '/api/health') {
        return Promise.resolve(new Response(JSON.stringify(body), { status }));
      }
      // #1327: a user who has saved their settings goes straight to the app.
      if (url === '/api/settings') {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              settings: { timeZone: 'Asia/Seoul', weightUnit: 'kg', currency: 'KRW' },
              saved: true,
            }),
          ),
        );
      }
      return answered.has(`${method} ${url.split('?')[0]}`)
        ? Promise.resolve(new Response(JSON.stringify(empty)))
        : unexpectedRequest(method, url);
    }),
  );

test('shows the server date from /api/health on the day log, the start page (#359)', async () => {
  health({ today: '2026-10-26' });
  window.history.replaceState(null, '', '/');
  render(<App queryClient={testQueryClient()} />);
  expect(screen.getByRole('heading', { level: 1, name: 'Day log' })).toBeInTheDocument();
  expect(await screen.findByText('Server connected · 2026-10-26')).toBeInTheDocument();
});

test('reports a server error as an alert', async () => {
  health({ error: 'Cannot connect to the database' }, 503);
  render(<App queryClient={testQueryClient()} />);
  expect(await findLive('alert')).toHaveTextContent('Cannot connect to the database');
});

test('each page has its own address and is marked in the main menu', async () => {
  health({ today: '2026-10-26' });
  render(<App queryClient={testQueryClient()} />);
  const menu = fullMenu();
  fireEvent.click(within(menu).getByRole('link', { name: 'Settings' }));
  expect(window.location.pathname).toBe('/settings');
  expect(await screen.findByRole('heading', { level: 1, name: 'Settings' })).toBeInTheDocument();
  expect(within(menu).getByRole('link', { name: 'Settings' })).toHaveAttribute(
    'aria-current',
    'page',
  );
});

const areas = [
  { label: 'Ledger', path: '/ledger', content: 'Monthly summary' },
  { label: 'Asset portfolio', path: '/portfolio', content: 'Assets and liabilities' },
  { label: 'Goals', path: '/goals', content: 'Savings goals' },
  { label: 'Mock trading', path: '/mock-trading', content: 'Create a mock trading account' },
];

test.each(areas)('the main menu opens the $label page', async ({ label, path, content }) => {
  health({ today: '2026-10-26' });
  window.history.replaceState(null, '', '/');
  render(<App queryClient={testQueryClient()} />);
  const menu = fullMenu();
  fireEvent.click(within(menu).getByRole('link', { name: label }));
  expect(window.location.pathname).toBe(path);
  expect(await screen.findByRole('heading', { level: 1, name: label })).toBeInTheDocument();
  expect(within(menu).getByRole('link', { name: label })).toHaveAttribute('aria-current', 'page');
  if (content) {
    expect(await screen.findByRole('heading', { level: 2, name: content })).toBeInTheDocument();
  }
});

test.each(areas)('opening $path directly shows the $label page', async ({ label, path }) => {
  health({ today: '2026-10-26' });
  window.history.replaceState(null, '', path);
  render(<App queryClient={testQueryClient()} />);
  expect(await screen.findByRole('heading', { level: 1, name: label })).toBeInTheDocument();
  expect(window.location.pathname).toBe(path);
});

test('an area page reports a server error as an alert', async () => {
  health({ error: 'Cannot connect to the database' }, 503);
  window.history.replaceState(null, '', '/ledger');
  render(<App queryClient={testQueryClient()} />);
  expect(await findLive('alert')).toHaveTextContent('Cannot connect to the database');
});

// #453: the first four are the phone's bottom tabs, so Reports moved up; Settings stays last (#359).
test('the main menu lists the pages in the shared order (#359)', () => {
  health({ today: '2026-10-26' });
  window.history.replaceState(null, '', '/');
  render(<App queryClient={testQueryClient()} />);
  const menu = fullMenu();
  expect(
    within(menu)
      .getAllByRole('link')
      .map((link) => link.textContent),
  ).toEqual([
    'Day log',
    'Ledger',
    'Asset portfolio',
    'Reports',
    'Goals',
    'Mock trading',
    'Dashboard',
    'Level',
    'Settings',
  ]);
});

test('the Dashboard is at /dashboard and is the last page before Settings (#359)', async () => {
  health({ today: '2026-10-26' });
  window.history.replaceState(null, '', '/dashboard');
  render(<App queryClient={testQueryClient()} />);
  expect(await screen.findByRole('heading', { level: 1, name: 'Dashboard' })).toBeInTheDocument();
  expect(window.location.pathname).toBe('/dashboard');
});

test('an unknown address falls back to the day log', async () => {
  health({ today: '2026-10-26' });
  window.history.replaceState(null, '', '/no-such-page');
  render(<App queryClient={testQueryClient()} />);
  expect(await screen.findByRole('heading', { level: 1, name: 'Day log' })).toBeInTheDocument();
  expect(window.location.pathname).toBe('/');
});

test("opening the app saves today's net worth once, whichever page opens (#49)", async () => {
  // A fresh module, so this page load has not saved yet.
  vi.resetModules();
  const { App: FreshApp } = await import('./app');
  health({ today: '2026-11-10' });
  window.history.replaceState(null, '', '/ledger');
  const { unmount } = render(<FreshApp />);
  await screen.findByText('Server connected · 2026-11-10');
  const saves = () =>
    vi
      .mocked(fetch)
      .mock.calls.filter(
        ([url, init]) => url === '/api/portfolio/net-worth' && init?.method === 'POST',
      );
  await vi.waitFor(() => expect(saves()).toHaveLength(1));
  unmount();
  render(<FreshApp />);
  await screen.findByText('Server connected · 2026-11-10');
  expect(saves()).toHaveLength(1);
});

test('opening the app adds the due fixed-cost entries once (#43)', async () => {
  vi.resetModules();
  const { App: FreshApp } = await import('./app');
  health({ today: '2026-11-10' });
  window.history.replaceState(null, '', '/');
  const { unmount } = render(<FreshApp />);
  await screen.findByText('Server connected · 2026-11-10');
  const adds = () =>
    vi.mocked(fetch).mock.calls.filter(([url]) => url === '/api/ledger/fixed-costs/generate');
  await vi.waitFor(() => expect(adds()).toHaveLength(1));
  unmount();
  // The ledger page waits for the same request instead of sending another.
  window.history.replaceState(null, '', '/ledger?tab=fixed-costs');
  render(<FreshApp />);
  await screen.findByRole('heading', { level: 2, name: 'Fixed costs' });
  expect(adds()).toHaveLength(1);
});

test('the main menu opens the Reports page (#62)', async () => {
  health({ today: '2026-10-26' });
  window.history.replaceState(null, '', '/');
  render(<App queryClient={testQueryClient()} />);
  const menu = fullMenu();
  fireEvent.click(within(menu).getByRole('link', { name: 'Reports' }));
  expect(window.location.pathname).toBe('/reports');
  expect(await screen.findByRole('heading', { level: 1, name: 'Reports' })).toBeInTheDocument();
  expect(
    await screen.findByText(
      'No reports yet. A report is saved once a week (Sunday to Saturday) or month with entries has ended.',
    ),
  ).toBeInTheDocument();
});

test.each([
  ['/week', '/dashboard?view=week', 'Week'],
  ['/week?date=2026-10-20', '/dashboard?date=2026-10-20&view=week', 'Week'],
  ['/12-weeks', '/dashboard?view=12weeks', '12 weeks'],
])('the old address %s opens the Dashboard on that view (#398)', async (from, to, view) => {
  health({ today: '2026-10-26' });
  window.history.replaceState(null, '', from);
  render(<App queryClient={testQueryClient()} />);
  expect(
    await screen.findByRole('heading', { level: 1, name: 'Dashboard' }, { timeout: 5000 }),
  ).toBeInTheDocument();
  expect(window.location.pathname + window.location.search).toBe(to);
  expect(screen.getByRole('radio', { name: view })).toBeChecked();
});
