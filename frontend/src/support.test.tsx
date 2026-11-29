import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { GovernmentSupport } from './support';
import { renderWithQuery } from './test/query';

// #430 Government support section: the yearly total, the monthly totals and the year picker.
let urls: string[];
let categoryFound: boolean;

beforeEach(() => {
  urls = [];
  categoryFound = true;
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-30T03:00:00Z'));
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) => {
      urls.push(url);
      const year = Number(new URL(url, 'http://x').searchParams.get('year'));
      return Promise.resolve(
        new Response(
          JSON.stringify({
            year,
            categoryFound,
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
