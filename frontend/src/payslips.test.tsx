import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { CardDeductionEstimate } from './card-deduction';
import { ledgerKeys } from './ledger-query';
import { Payslips } from './payslips';
import { renderWithQuery, testQueryClient } from './test/query';

// #391 Payslips section: year-to-date totals, the live net pay, save and edit.
const month = new Date().toISOString().slice(0, 7);
let payslips: unknown[];
let calls: { method: string; url: string; body: unknown }[];

const answer = () => ({
  year: new Date().getFullYear(),
  payslips,
  yearToDate: {
    count: payslips.length,
    totalPay: 3_000_000,
    tax: 110_000,
    insurance: 239_000,
    deductions: 349_000,
    netPay: 2_651_000,
  },
});

beforeEach(() => {
  calls = [];
  payslips = [
    {
      id: 7,
      payMonth: month,
      payDate: `${month}-25`,
      grossPay: 3_000_000,
      totalPay: 3_000_000,
      netPay: 2_651_000,
      lines: [
        { id: 1, kind: 'deduction', code: 'income_tax', name: null, amount: 110_000 },
        { id: 2, kind: 'deduction', code: 'national_pension', name: null, amount: 239_000 },
      ],
    },
  ];
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      calls.push({ method, url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      if (method === 'DELETE') return Promise.resolve(new Response(null, { status: 204 }));
      return Promise.resolve(new Response(JSON.stringify(method === 'GET' ? answer() : {})));
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

test('shows the year-to-date totals and the saved payslips', async () => {
  renderWithQuery(<Payslips />);
  expect(await screen.findByText('₩110,000')).toBeTruthy();
  expect(screen.getByText('Tax to date')).toBeTruthy();
  expect(screen.getByText('₩239,000')).toBeTruthy();
  expect(screen.getByRole('button', { name: `Edit the ${month} payslip` })).toBeTruthy();
});

test('the net pay follows the typed amounts and is what is saved', async () => {
  renderWithQuery(<Payslips />);
  await screen.findByText('Tax to date');
  fireEvent.change(screen.getByLabelText('Gross pay'), { target: { value: '3,000,000' } });
  fireEvent.change(screen.getByLabelText('Income tax'), { target: { value: '100000' } });
  fireEvent.change(screen.getByLabelText('Bonus name'), { target: { value: 'Meal' } });
  fireEvent.change(screen.getByLabelText('Bonus'), { target: { value: '200000' } });
  expect(screen.getByText('Net pay: ₩3,100,000')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Save payslip' }));
  await waitFor(() => expect(calls.some((call) => call.method === 'POST')).toBe(true));
  expect(calls.find((call) => call.method === 'POST')?.body).toEqual({
    payMonth: month,
    grossPay: 3_000_000,
    netPay: 3_100_000,
    lines: [
      { kind: 'deduction', code: 'income_tax', amount: 100_000 },
      { kind: 'bonus', code: 'other', name: 'Meal', amount: 200_000 },
    ],
  });
});

test('a bonus without a name is refused before it is sent', async () => {
  renderWithQuery(<Payslips />);
  await screen.findByText('Tax to date');
  fireEvent.change(screen.getByLabelText('Gross pay'), { target: { value: '3000000' } });
  fireEvent.change(screen.getByLabelText('Bonus'), { target: { value: '5' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save payslip' }));
  expect(await screen.findByText('Name the bonus')).toBeTruthy();
  expect(calls.some((call) => call.method === 'POST')).toBe(false);
});

test('editing loads the payslip and saves with PUT to the same id', async () => {
  renderWithQuery(<Payslips />);
  fireEvent.click(await screen.findByRole('button', { name: `Edit the ${month} payslip` }));
  expect(screen.getByLabelText<HTMLInputElement>('Gross pay').value).toBe('3000000');
  expect(screen.getByLabelText<HTMLInputElement>('National pension').value).toBe('239000');
  fireEvent.change(screen.getByLabelText('Income tax'), { target: { value: '100000' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(calls.some((call) => call.method === 'PUT')).toBe(true));
  const put = calls.find((call) => call.method === 'PUT')!;
  expect(put.url).toBe('/api/ledger/payslips/7');
  expect((put.body as { netPay: number }).netPay).toBe(2_661_000);
});

test('deleting a payslip asks first, and focus returns to the section title (#585)', async () => {
  renderWithQuery(<Payslips />);
  const open = async () =>
    fireEvent.click(await screen.findByRole('button', { name: `Delete the ${month} payslip` }));
  const title = () => screen.getByRole('heading', { name: 'Payslips' });
  await open();
  const question = await screen.findByRole('dialog', { name: `Delete the ${month} payslip?` });
  expect(question).toHaveAccessibleDescription(
    'The salary entry it added to the ledger is deleted too.',
  );
  fireEvent.click(within(question).getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(title()).toHaveFocus());
  expect(calls.some((call) => call.method === 'DELETE')).toBe(false);

  await open();
  // The row is gone from the list that loads after the delete.
  payslips = [];
  fireEvent.click(
    within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete' }),
  );
  await waitFor(() =>
    expect(calls.some((c) => c.method === 'DELETE' && c.url === '/api/ledger/payslips/7')).toBe(
      true,
    ),
  );
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  await waitFor(() => expect(title()).toHaveFocus());
});

// #581 A payslip also changes the salary entry and the card deduction total, so every ledger read loads again.
test('after a save the card deduction shows the new payslip total and the entries are stale', async () => {
  let total = 1_000_000;
  const payslipFetch = vi.mocked(fetch).getMockImplementation()!;
  vi.mocked(fetch).mockImplementation((url, init) => {
    if (String(url).startsWith('/api/ledger/tax/')) {
      return Promise.resolve(
        new Response(
          JSON.stringify({
            year: Number(month.slice(0, 4)),
            totalSalary: null,
            payslipTotal: total,
            spending: { creditCard: 0, debitCard: 0, cash: 0, unknown: 0 },
            estimate: null,
            rules: { thresholdPercent: 25, creditPercent: 15, debitCashPercent: 30 },
          }),
        ),
      );
    }
    if (init?.method === 'POST') total = 4_000_000;
    return payslipFetch(url, init);
  });
  const entries = ledgerKeys.entries('page=1');
  testQueryClient().setQueryData(entries, { entries: [], total: 0 });
  renderWithQuery(
    <>
      <Payslips />
      <CardDeductionEstimate />
    </>,
  );
  expect(await screen.findByRole('button', { name: 'Use payslips: ₩1,000,000' })).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Gross pay'), { target: { value: '3,000,000' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save payslip' }));
  expect(await screen.findByRole('button', { name: 'Use payslips: ₩4,000,000' })).toBeTruthy();
  expect(testQueryClient().getQueryState(entries)?.isInvalidated).toBe(true);
});

test('saving a payslip for another year shows the fresh list of that year (#581)', async () => {
  const lastYear = String(Number(month.slice(0, 4)) - 1);
  const saved = `${lastYear}-12`;
  renderWithQuery(<Payslips />);
  await screen.findByText('Tax to date');
  // Last year's list is already loaded, so without a reload it would be shown as it was.
  const thisYear = payslips;
  payslips = [];
  fireEvent.change(screen.getByLabelText('Year'), { target: { value: lastYear } });
  await screen.findByText(`No payslips for ${lastYear}.`);
  fireEvent.change(screen.getByLabelText('Year'), { target: { value: month.slice(0, 4) } });
  await screen.findByRole('button', { name: `Edit the ${month} payslip` });

  payslips = [{ ...(thisYear[0] as object), id: 8, payMonth: saved }];
  fireEvent.change(screen.getByLabelText('Pay month'), { target: { value: saved } });
  fireEvent.change(screen.getByLabelText('Gross pay'), { target: { value: '3,000,000' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save payslip' }));
  expect(await screen.findByRole('button', { name: `Edit the ${saved} payslip` })).toBeTruthy();
});
