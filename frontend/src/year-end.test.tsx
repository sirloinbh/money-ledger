import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { ledgerKeys } from './ledger-query';
import { renderWithQuery, testQueryClient } from './test/query';
import { YearEndSettlement } from './year-end';

// #392 Year-end settlement section: the record, the comparison, the January to March reminder.
let settlement: object | null;
let calls: { method: string; url: string; body: unknown }[];

const answer = () => ({
  year: 2026,
  settlement,
  comparison: {
    payslips: { count: 12, totalPay: 39_000_000, withheldTax: 1_099_992 },
    salaryDifference: settlement ? 1_000_000 : null,
    withheldTaxDifference: settlement ? 100_008 : null,
    cardDeduction: 1_650_000,
  },
});

const saved = {
  year: 2026,
  totalSalary: 40_000_000,
  determinedTax: 900_000,
  withheldTax: 1_200_000,
  result: 300_000,
  kind: 'refund',
  payMonth: '2027-02',
  payDate: '2027-02-25',
  note: 'Medical',
};

function today(date: string) {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(`${date}T03:00:00Z`));
}

beforeEach(() => {
  settlement = null;
  calls = [];
  today('2027-02-10');
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      calls.push({ method, url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      if (method === 'DELETE') return Promise.resolve(new Response(null, { status: 204 }));
      if (method === 'PUT') settlement = saved;
      return Promise.resolve(new Response(JSON.stringify(answer())));
    }),
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test('reminds from January to March when last year has no record', async () => {
  renderWithQuery(<YearEndSettlement />);
  expect(await screen.findByText('No year-end settlement is saved for 2026.')).toBeTruthy();
});

test('no reminder after March or once the record exists', async () => {
  today('2027-05-10');
  renderWithQuery(<YearEndSettlement />);
  await screen.findByText('No settlement saved for 2026.');
  expect(screen.queryByText(/is saved for 2026/)).toBeNull();
});

test('shows the saved result next to the payslip figures', async () => {
  settlement = saved;
  renderWithQuery(<YearEndSettlement />);
  expect(await screen.findByText('Refund')).toBeTruthy();
  expect(screen.getByText('₩300,000')).toBeTruthy();
  expect(screen.getByText('₩1,099,992')).toBeTruthy();
  expect(screen.getByText('+₩100,008')).toBeTruthy();
  expect(screen.getByText('+₩1,000,000')).toBeTruthy();
  expect(screen.getByText('₩1,650,000')).toBeTruthy();
  expect(screen.queryByText(/is saved for 2026/)).toBeNull();
});

test('saving sends the figures, the month and the note, and makes the entries stale', async () => {
  const entries = ledgerKeys.entries('page=1');
  testQueryClient().setQueryData(entries, { entries: [], total: 0 });
  renderWithQuery(<YearEndSettlement />);
  await screen.findByText('No settlement saved for 2026.');
  fireEvent.change(screen.getByLabelText('Total salary'), { target: { value: '40,000,000' } });
  fireEvent.change(screen.getByLabelText('Determined tax'), { target: { value: '900000' } });
  fireEvent.change(screen.getByLabelText('Tax already withheld'), { target: { value: '1200000' } });
  fireEvent.change(screen.getByLabelText('Payment month'), { target: { value: '2027-02' } });
  fireEvent.change(screen.getByLabelText('Deductions to remember (optional)'), {
    target: { value: 'Medical' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Save settlement' }));
  await waitFor(() => expect(calls.some((call) => call.method === 'PUT')).toBe(true));
  expect(calls.find((call) => call.method === 'PUT')).toMatchObject({
    url: '/api/ledger/settlements',
    body: {
      year: 2026,
      totalSalary: 40_000_000,
      determinedTax: 900_000,
      withheldTax: 1_200_000,
      payMonth: '2027-02',
      note: 'Medical',
    },
  });
  // #581 The settlement posts an entry, so the entry list must load again.
  await waitFor(() => expect(testQueryClient().getQueryState(entries)?.isInvalidated).toBe(true));
});

test('a figure that is not a whole number of won is refused before it is sent', async () => {
  renderWithQuery(<YearEndSettlement />);
  await screen.findByText('No settlement saved for 2026.');
  fireEvent.change(screen.getByLabelText('Total salary'), { target: { value: '1.5' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save settlement' }));
  expect(await screen.findByText(/whole number of won/)).toBeTruthy();
  expect(calls.some((call) => call.method === 'PUT')).toBe(false);
});

test('edit loads the record, and delete asks first and then calls DELETE for the year', async () => {
  settlement = saved;
  renderWithQuery(<YearEndSettlement />);
  fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
  expect(screen.getByLabelText<HTMLInputElement>('Determined tax').value).toBe('900000');
  fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
  const question = await screen.findByRole('dialog', { name: 'Delete the 2026 settlement?' });
  expect(question).toHaveAccessibleDescription('The entry it added to the ledger is deleted too.');
  expect(calls.some((call) => call.method === 'DELETE')).toBe(false);
  fireEvent.click(within(question).getByRole('button', { name: 'Delete' }));
  await waitFor(() =>
    expect(
      calls.some((c) => c.method === 'DELETE' && c.url === '/api/ledger/settlements/2026'),
    ).toBe(true),
  );
  await waitFor(() =>
    expect(screen.getByRole('heading', { name: 'Year-end settlement' })).toHaveFocus(),
  );
});
