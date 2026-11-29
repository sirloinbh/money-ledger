import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';

import { findLive } from './test/live';
import { renderWithQuery } from './test/query';

let requests: { method: string; url: string; body: unknown }[];
let debts: { id: number; name: string; type: string; currency: string; valueKrw: number | null }[];
let loans: unknown[];

const json = (body: unknown, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(body), { status }));

const schedule = Array.from({ length: 14 }, (_, index) => ({
  month: `2026-${String(index + 1).padStart(2, '0')}`
    .replace('2026-13', '2027-01')
    .replace('2026-14', '2027-02'),
  date: '2026-12-10',
  interest: 10_000 - index * 100,
  principal: 80_000,
  balanceAfter: 1_000_000 - (index + 1) * 80_000,
}));
const loan = {
  id: 1,
  name: 'Home loan',
  principal: 1_200_000,
  annualRate: '4.5000',
  repayment: 'equal_payment',
  termMonths: 24,
  paymentDay: 10,
  startMonth: '2026-10',
  debtAssetId: 5,
  debtAssetName: 'Bank loan',
  categoryId: 3,
  categoryName: '대출이자',
  categoryHidden: false,
  balance: 1_120_000,
  paidMonths: 1,
  paid: [
    {
      month: '2026-11',
      interest: 4500,
      principalPaid: 80_000,
      balanceAfter: 1_120_000,
      adjusted: false,
    },
  ],
  schedule,
};

function fakeApi() {
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init: RequestInit = {}) => {
      const method = init.method ?? 'GET';
      const body: unknown = init.body ? JSON.parse(init.body as string) : undefined;
      requests.push({ method, url, body });
      if (url.endsWith('/fixed-costs/generate')) return json({ added: 0 });
      if (url === '/api/portfolio/assets') {
        return json({ assets: debts, totals: {}, allocation: {} });
      }
      if (url === '/api/ledger/loans' && method === 'GET') return json({ loans });
      return json({ loan });
    }),
  );
}

let LoanManager: typeof import('./loans').LoanManager;
beforeEach(async () => {
  requests = [];
  loans = [loan];
  debts = [{ id: 5, name: 'Bank loan', type: 'debt', currency: 'KRW', valueKrw: 1_120_000 }];
  fakeApi();
  vi.resetModules();
  ({ LoanManager } = await import('./loans'));
});

test('shows the balance, the next payment and the first months of the schedule', async () => {
  renderWithQuery(<LoanManager />);
  expect(await screen.findByText('Home loan')).toBeInTheDocument();
  expect(screen.getByText(/1 of 24 months paid/)).toBeInTheDocument();
  expect(screen.getByText(/lowers Bank loan/)).toBeInTheDocument();
  // Twelve months at first, the rest on request.
  expect(screen.getAllByRole('row')).toHaveLength(13);
  fireEvent.click(screen.getByRole('button', { name: 'Show all 14 months' }));
  expect(screen.getAllByRole('row')).toHaveLength(15);
});

test('adds a loan with the chosen debt asset', async () => {
  renderWithQuery(<LoanManager />);
  await screen.findByText('Home loan');
  fireEvent.click(screen.getByRole('button', { name: 'Add loan' }));
  const type = (label: string, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  type('Name', 'Car loan');
  type('Owed at the first payment (KRW)', '3,000,000');
  type('Yearly rate (%)', '5.25');
  type('Repayment', 'equal_principal');
  type('Months left', '36');
  type('Payment day of the month', '25');
  type('First payment month', '2026-12');
  type('Debt asset it lowers', '5');
  fireEvent.click(screen.getByRole('button', { name: 'Add' }));
  await waitFor(() =>
    expect(requests.some((r) => r.method === 'POST' && r.url === '/api/ledger/loans')).toBe(true),
  );
  expect(requests.find((r) => r.method === 'POST' && r.url === '/api/ledger/loans')?.body).toEqual({
    name: 'Car loan',
    annualRate: '5.25',
    paymentDay: 25,
    principal: 3_000_000,
    repayment: 'equal_principal',
    termMonths: 36,
    startMonth: '2026-12',
    debtAssetId: 5,
  });
  expect(await findLive('status')).toHaveTextContent('Car loan added');
});

test('refuses a rate above 100 without sending anything', async () => {
  renderWithQuery(<LoanManager />);
  await screen.findByText('Home loan');
  fireEvent.click(screen.getByRole('button', { name: 'Add loan' }));
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'X' } });
  fireEvent.change(screen.getByLabelText('Owed at the first payment (KRW)'), {
    target: { value: '1000' },
  });
  fireEvent.change(screen.getByLabelText('Yearly rate (%)'), { target: { value: '101' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add' }));
  expect(await findLive('alert')).toHaveTextContent('Enter the yearly rate in percent');
  expect(requests.some((r) => r.method === 'POST' && r.url === '/api/ledger/loans')).toBe(false);
});

test('corrects the latest month with the amounts the bank charged', async () => {
  renderWithQuery(<LoanManager />);
  await screen.findByText('Home loan');
  fireEvent.click(screen.getByRole('button', { name: /Correct .* of Home loan/ }));
  fireEvent.change(screen.getByLabelText('Interest (KRW)'), { target: { value: '4,700' } });
  fireEvent.change(screen.getByLabelText('Principal paid (KRW)'), { target: { value: '79000' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(requests.some((r) => r.method === 'PUT')).toBe(true));
  const put = requests.find((r) => r.method === 'PUT')!;
  expect(put.url).toBe('/api/ledger/loans/1/months/2026-11');
  expect(put.body).toEqual({ interest: 4700, principal: 79_000 });
});

test('asks for a debt asset first when there is none', async () => {
  debts = [];
  loans = [];
  renderWithQuery(<LoanManager />);
  expect(await screen.findByText('There are no loans yet.')).toBeInTheDocument();
  expect(
    screen.getByText(/Add a debt asset in won on the Portfolio page first/),
  ).toBeInTheDocument();
});
