import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, expect, test, vi } from 'vitest';

import { findLive } from './test/live';
import { renderWithQuery } from './test/query';

let requests: { method: string; url: string; body: unknown }[];
let cash: { id: number; name: string; type: string; currency: string; valueKrw: number | null }[];
let accounts: unknown[];

const json = (body: unknown, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(body), { status }));

const account = {
  id: 1,
  name: 'Date savings',
  monthlyAmount: 100_000,
  depositDay: 10,
  startMonth: '2026-11',
  termMonths: 12,
  annualRate: '3.5000',
  interestType: 'simple',
  assetId: 5,
  assetName: 'Savings account',
  depositsMade: 3,
  deposited: 300_000,
  expectedInterest: 22_750,
  maturityDate: '2027-11-10',
  nextDeposit: '2027-02-10',
  finished: false,
  interestPaid: null,
  goals: [{ id: 2, name: 'House' }],
};

function fakeApi() {
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init: RequestInit = {}) => {
      const method = init.method ?? 'GET';
      const body: unknown = init.body ? JSON.parse(init.body as string) : undefined;
      requests.push({ method, url, body });
      if (url.endsWith('/fixed-costs/generate')) return json({ added: 0 });
      if (url === '/api/portfolio/assets')
        return json({ assets: cash, totals: {}, allocation: {} });
      if (url === '/api/ledger/savings' && method === 'GET') return json({ savings: accounts });
      return json({ savings: account });
    }),
  );
}

let SavingsManager: typeof import('./savings').SavingsManager;
beforeEach(async () => {
  requests = [];
  accounts = [account];
  cash = [{ id: 5, name: 'Savings account', type: 'cash', currency: 'KRW', valueKrw: 500_000 }];
  fakeApi();
  vi.resetModules();
  ({ SavingsManager } = await import('./savings'));
});

const show = () =>
  renderWithQuery(
    <MemoryRouter>
      <SavingsManager />
    </MemoryRouter>,
  );
const posted = () =>
  requests.find((request) => request.method === 'POST' && request.url === '/api/ledger/savings');

test('shows the deposits made, the maturity, the expected interest and the goal that uses it', async () => {
  show();
  expect(await screen.findByText('Date savings')).toBeInTheDocument();
  expect(screen.getByText(/3 of 12 months/)).toBeInTheDocument();
  expect(screen.getByText(/Matures 2027-11-10/)).toBeInTheDocument();
  expect(screen.getByText(/expected interest ₩22,750/)).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'House' })).toHaveAttribute('href', '/goals');
});

test('a matured account shows the interest that was paid', async () => {
  accounts = [
    { ...account, finished: true, interestPaid: 22_750, nextDeposit: null, depositsMade: 12 },
  ];
  show();
  expect(await screen.findByText('Matured')).toBeInTheDocument();
  expect(screen.getByText(/interest paid ₩22,750/)).toBeInTheDocument();
});

test('adds an account with the chosen cash asset', async () => {
  show();
  await screen.findByText('Date savings');
  fireEvent.click(screen.getByRole('button', { name: 'Add savings account' }));
  const type = (label: string, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  type('Name', 'Trip');
  type('Deposit day of the month', '25');
  type('Monthly deposit (KRW)', '200,000');
  type('Months of deposits', '24');
  type('Yearly rate (%)', '4.2');
  type('Interest', 'compound');
  type('First deposit month', '2026-12');
  type('Cash asset it fills', '5');
  fireEvent.click(screen.getByRole('button', { name: 'Add' }));
  await waitFor(() => expect(posted()).toBeDefined());
  expect(posted()?.body).toEqual({
    name: 'Trip',
    depositDay: 25,
    monthlyAmount: 200_000,
    startMonth: '2026-12',
    termMonths: 24,
    annualRate: '4.2',
    interestType: 'compound',
    assetId: 5,
  });
  expect(await findLive('status')).toHaveTextContent('Trip added');
});

test('refuses a rate above 100 without sending anything', async () => {
  show();
  await screen.findByText('Date savings');
  fireEvent.click(screen.getByRole('button', { name: 'Add savings account' }));
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'X' } });
  fireEvent.change(screen.getByLabelText('Deposit day of the month'), { target: { value: '5' } });
  fireEvent.change(screen.getByLabelText('Monthly deposit (KRW)'), { target: { value: '1000' } });
  fireEvent.change(screen.getByLabelText('Months of deposits'), { target: { value: '6' } });
  fireEvent.change(screen.getByLabelText('Yearly rate (%)'), { target: { value: '101' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add' }));
  expect(await findLive('alert')).toHaveTextContent('Enter the yearly rate in percent');
  expect(posted()).toBeUndefined();
});

test('asks for a cash asset first when there is none', async () => {
  cash = [];
  accounts = [];
  show();
  expect(await screen.findByText('There are no savings accounts yet.')).toBeInTheDocument();
  expect(
    screen.getByText(/Add a cash asset in won on the Portfolio page first/),
  ).toBeInTheDocument();
});

/** Presses a button the way a keyboard does: it has the focus first. */
const press = (name: string | RegExp, area: HTMLElement = document.body) => {
  const button = within(area).getByRole('button', { name });
  button.focus();
  fireEvent.click(button);
};

test('the focus follows a form that opens, is cancelled and is saved (#592)', async () => {
  show();
  await screen.findByText('Date savings');
  press('Edit Date savings');
  expect(screen.getByLabelText('Name')).toHaveFocus();
  press('Cancel');
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Edit Date savings' })).toHaveFocus(),
  );

  press('Add savings account');
  expect(screen.getByLabelText('Name')).toHaveFocus();
  press('Cancel');
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Add savings account' })).toHaveFocus(),
  );

  // While the save runs its button keeps the focus, and a second press or a Cancel does nothing.
  press('Edit Date savings');
  let answer = () => {};
  const real = vi.mocked(fetch).getMockImplementation()!;
  const patches = vi.fn();
  vi.mocked(fetch).mockImplementation((url, init) => {
    if (init?.method !== 'PATCH') return real(url, init);
    patches();
    return new Promise((resolve) => {
      answer = () => resolve(real(url, init));
    });
  });
  press('Save');
  const save = screen.getByRole('button', { name: 'Save' });
  await waitFor(() => expect(save).toHaveAttribute('aria-disabled', 'true'));
  expect(save).toHaveFocus();
  fireEvent.click(save);
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(patches).toHaveBeenCalledTimes(1);
  expect(save).toBeInTheDocument();
  answer();
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Edit Date savings' })).toHaveFocus(),
  );
});

test('remove: Cancel and a failure keep the button, a success moves the focus to the title (#592)', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {}); // the dialog logs the failure
  show();
  await screen.findByText('Date savings');
  const confirm = async (name: string) => press(name, await screen.findByRole('dialog'));
  const row = () => screen.getByRole('button', { name: 'Remove Date savings' });
  press('Remove Date savings');
  await confirm('Cancel');
  await waitFor(() => expect(row()).toHaveFocus());

  const real = vi.mocked(fetch).getMockImplementation()!;
  let fail = true;
  vi.mocked(fetch).mockImplementation((url, init) => {
    if (init?.method !== 'DELETE') return real(url, init);
    if (fail) return json({ error: 'Try later' }, 500);
    accounts = [];
    return Promise.resolve(new Response(null, { status: 204 }));
  });
  press('Remove Date savings');
  await confirm('Remove');
  await waitFor(() =>
    expect(document.getElementById('savings-notice')).toHaveTextContent('Try later'),
  );
  await waitFor(() =>
    expect(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Remove' }),
    ).not.toHaveAttribute('aria-disabled'),
  );
  await confirm('Cancel');
  await waitFor(() => expect(row()).toHaveFocus());

  fail = false;
  press('Remove Date savings');
  await confirm('Remove');
  await waitFor(() => expect(screen.queryByText('Date savings')).toBeNull());
  await waitFor(() =>
    expect(screen.getByRole('heading', { name: 'Installment savings' })).toHaveFocus(),
  );
});
