import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { GovernmentSupport } from './support';
import { renderWithQuery } from './test/query';

// #430 Government support section: the yearly total, the monthly totals and the year picker.
let urls: string[];
let categoryFound: boolean;
let calls: { method: string; url: string; body: unknown }[];
let reminders: object[];
let marked: { entryId: number; date: string; amount: number; program: string }[];

beforeEach(() => {
  urls = [];
  calls = [];
  marked = [];
  reminders = [];
  categoryFound = true;
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-30T03:00:00Z'));
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      calls.push({ method, url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      if (url.includes('/support/programs')) {
        return Promise.resolve(new Response(JSON.stringify({ programs: [] })));
      }
      if (url.includes('/support/reminders')) {
        if (method === 'POST') {
          reminders = [
            {
              id: 1,
              name: 'Basic pension',
              month: 3,
              amount: 400_000,
              note: '',
              active: true,
              paidAmount: null,
              state: 'missed',
            },
          ];
          return Promise.resolve(new Response(JSON.stringify({ id: 1 }), { status: 201 }));
        }
        if (method === 'DELETE') {
          reminders = [];
          return Promise.resolve(new Response(null, { status: 204 }));
        }
        if (method === 'PUT') return Promise.resolve(new Response(JSON.stringify({ id: 1 })));
        return Promise.resolve(new Response(JSON.stringify({ year: 2026, reminders })));
      }
      if (method === 'PUT') {
        marked = [{ entryId: 7, date: '2026-05-10', amount: 400_000, program: 'Child allowance' }];
        return Promise.resolve(new Response(JSON.stringify({ entryId: 7 })));
      }
      if (method === 'DELETE') {
        marked = [];
        return Promise.resolve(new Response(null, { status: 204 }));
      }
      if (url.endsWith('/support/deposits')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              deposits: marked.length
                ? []
                : [{ id: 7, date: '2026-05-10', amount: 400_000, merchant: 'Gov', memo: '' }],
            }),
          ),
        );
      }
      urls.push(url);
      const year = Number(new URL(url, 'http://x').searchParams.get('year'));
      return Promise.resolve(
        new Response(
          JSON.stringify({
            year,
            categoryFound,
            programs: marked.map((row) => ({ program: row.program, total: row.amount, count: 1 })),
            marked,
            total: year === 2026 ? 700_000 : 0,
            months: Array.from({ length: 12 }, (_, index) => ({
              month: index + 1,
              total: year === 2026 && index === 2 ? 700_000 : 0,
            })),
          }),
        ),
      );
    }),
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test('shows the total of this year and each month', async () => {
  renderWithQuery(<GovernmentSupport />);
  expect(await screen.findByText('Support received in 2026')).toBeInTheDocument();
  expect(screen.getByText('₩700,000', { selector: 'strong' })).toBeInTheDocument();
  const list = screen.getByRole('list', { name: 'Support by month' });
  expect(list).toHaveTextContent('2026-03₩700,000');
  expect(list.querySelectorAll('li')).toHaveLength(12);
  expect(urls[0]).toBe('/api/ledger/support/summary?year=2026');
});

test('choosing another year loads that year', async () => {
  renderWithQuery(<GovernmentSupport />);
  await screen.findByText('Support received in 2026');
  fireEvent.change(screen.getByLabelText('Year'), { target: { value: '2025' } });
  expect(await screen.findByText('Support received in 2025')).toBeInTheDocument();
  await waitFor(() => expect(urls).toContain('/api/ledger/support/summary?year=2025'));
});

test('says so when the category is missing or renamed', async () => {
  categoryFound = false;
  renderWithQuery(<GovernmentSupport />);
  expect(await screen.findByText(/missing or renamed/)).toBeInTheDocument();
});

test('marks a deposit as support with a program name and removes the mark again', async () => {
  renderWithQuery(<GovernmentSupport />);
  const button = await screen.findByRole('button', { name: 'Mark 2026-05-10 ₩400,000 as support' });

  fireEvent.click(button);
  expect(await screen.findByText('Enter the program name first')).toBeInTheDocument();
  expect(calls.some((call) => call.method === 'PUT')).toBe(false);

  fireEvent.change(screen.getByLabelText('Program name'), { target: { value: 'Child allowance' } });
  fireEvent.click(button);
  expect(await screen.findByRole('list', { name: 'Marked deposits' })).toHaveTextContent(
    '2026-05-10 Child allowance ₩400,000',
  );
  const put = calls.find((call) => call.method === 'PUT');
  expect(put?.url).toBe('/api/ledger/support/marks/7');
  expect(put?.body).toEqual({ program: 'Child allowance' });
  expect(screen.getByRole('list', { name: 'Support by program' })).toHaveTextContent(
    'Child allowance',
  );

  fireEvent.click(
    screen.getByRole('button', { name: 'Remove the support mark of 2026-05-10 ₩400,000' }),
  );
  await waitFor(() => expect(screen.queryByRole('list', { name: 'Marked deposits' })).toBeNull());
  expect(calls.find((call) => call.method === 'DELETE')?.url).toBe('/api/ledger/support/marks/7');
});

test('adds an expected payment, shows its state and deletes it', async () => {
  renderWithQuery(<GovernmentSupport />);
  expect(await screen.findByText('No expected payments yet.')).toBeInTheDocument();

  fireEvent.change(screen.getByLabelText('Expected payment'), {
    target: { value: 'Basic pension' },
  });
  fireEvent.change(screen.getByLabelText('Amount (optional)'), { target: { value: '400,000' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add expected payment' }));

  const list = await screen.findByRole('list', { name: 'Expected payments' });
  await waitFor(() => expect(list).toHaveTextContent('Basic pension, month 3, ₩400,000: Missed'));
  const post = calls.find((call) => call.method === 'POST');
  expect(post?.body).toEqual({ name: 'Basic pension', month: 3, amount: 400_000 });

  fireEvent.click(screen.getByRole('button', { name: 'Turn off Basic pension' }));
  await waitFor(() =>
    expect(
      calls.find((call) => call.method === 'PUT' && call.url.includes('/reminders/1'))?.body,
    ).toMatchObject({
      active: false,
    }),
  );

  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Delete Basic pension' })).toBeEnabled(),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Delete Basic pension' }));
  await screen.findByRole('dialog', { name: 'Delete the expected payment Basic pension?' });
  expect(calls.some((call) => call.method === 'DELETE')).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
  expect(await screen.findByText('No expected payments yet.')).toBeInTheDocument();
  await waitFor(() =>
    expect(screen.getByRole('heading', { name: 'Expected payments' })).toHaveFocus(),
  );
});
