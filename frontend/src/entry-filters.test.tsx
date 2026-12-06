import { act, fireEvent, screen, within } from '@testing-library/react';
import { MemoryRouter, useLocation, useSearchParams } from 'react-router';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { EntryManager } from './entries';
import {
  apiQuery,
  monthRange,
  periodLabel,
  quickRanges,
  readFilters,
  shiftMonth,
  wholeMonth,
  writeFilters,
} from './entry-filters-state';
import { getLive, queryLive } from './test/live';
import { renderWithQuery } from './test/query';

describe('filter helpers', () => {
  test('a month runs from its first to its last day, leap years included', () => {
    expect(monthRange('2026-11')).toEqual({ from: '2026-11-01', to: '2026-11-30' });
    expect(monthRange('2028-02')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
    expect(monthRange('2026-12')).toEqual({ from: '2026-12-01', to: '2026-12-31' });
  });

  test('months shift across years', () => {
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
  });

  test('without a period in the address the list is this month; an empty one is every date', () => {
    expect(readFilters(new URLSearchParams(''), '2026-11-03')).toEqual({
      from: '2026-11-01',
      to: '2026-11-30',
      kind: '',
      category: '',
      q: '',
      page: 1,
    });
    expect(readFilters(new URLSearchParams('from=&to=&page=x&kind=x'), '2026-11-03')).toEqual({
      from: '',
      to: '',
      kind: '',
      category: '',
      q: '',
      page: 1,
    });
  });

  test('the address keeps an empty period, the API query leaves it out', () => {
    const filters = {
      from: '',
      to: '',
      kind: 'expense',
      category: 'none',
      q: ' Coffee ',
      page: 2,
    } as const;
    expect(writeFilters(filters).toString()).toBe(
      'from=&to=&kind=expense&category=none&q=Coffee&page=2',
    );
    expect(apiQuery(filters, 50)).toBe('kind=expense&category=none&q=Coffee&page=2&size=50');
  });

  test('values the server would refuse are dropped from the address', () => {
    const read = (search: string) => readFilters(new URLSearchParams(search), '2026-11-03');
    expect(read('from=2026-13-01&to=2026-11-30&category=abc')).toMatchObject({
      from: '',
      to: '2026-11-30',
      category: '',
    });
    expect(read('from=2026-02-30&to=0999-01-01&category=none')).toMatchObject({
      from: '',
      to: '',
      category: 'none',
    });
    // A start after the end: back to this month.
    expect(read('from=2026-11-30&to=2026-11-01')).toMatchObject({
      from: '2026-11-01',
      to: '2026-11-30',
    });
  });

  test('a whole month is named by its month, other periods by their dates', () => {
    expect(periodLabel({ from: '2026-11-01', to: '2026-11-30' })).toBe('November 2026');
    expect(periodLabel({ from: '2026-11-01', to: '2026-11-15' })).toBe('2026-11-01 – 2026-11-15');
    expect(periodLabel({ from: '2026-11-01', to: '' })).toBe('From 2026-11-01');
    expect(periodLabel({ from: '', to: '' })).toBe('All time');
  });
});

const entry = (id: number, date: string) => ({
  id,
  date,
  kind: 'expense',
  amount: 1000 * id,
  categoryId: 1,
  categoryName: 'Food',
  merchant: '',
  memo: `Entry ${id}`,
});

let listUrls: string[];
let answer: (url: string) => Promise<Response>;
// Saves and deletes; `log` records list loads and writes in the order they finish.
let write: (url: string, init: RequestInit) => Promise<Response>;
let log: string[];

const json = (body: unknown, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(body), { status }));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-02T15:30:00Z')); // 2026-11-03 in Seoul
  listUrls = [];
  log = [];
  write = () => json({ entry: entry(9, '2026-11-03') }, 201);
  answer = () => json({ entries: [entry(1, '2026-11-02')], total: 1, page: 1, pageSize: 50 });
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init: RequestInit = {}) => {
      if ((init.method ?? 'GET') !== 'GET') {
        return write(url, init).then((response) => {
          log.push(`${init.method} done`);
          return response;
        });
      }
      if (url === '/api/ledger/categories') {
        return json({
          categories: [
            { id: 1, kind: 'expense', name: 'Food', hidden: false },
            { id: 2, kind: 'expense', name: 'Leisure', hidden: true },
            { id: 3, kind: 'income', name: 'Salary', hidden: false },
          ],
        });
      }
      listUrls.push(url);
      return answer(url).then((response) => {
        log.push(`GET ${new URL(url, 'http://x').searchParams.get('from')}`);
        return response;
      });
    }),
  );
});

afterEach(() => {
  vi.useRealTimers();
});

function Address() {
  const location = useLocation();
  return <output aria-label="Address">{location.search}</output>;
}

const show = async (path = '/ledger') => {
  const view = renderWithQuery(
    <MemoryRouter initialEntries={[path]}>
      <EntryManager />
      <Address />
    </MemoryRouter>,
  );
  // The filter's category choices are loaded: more than All and Uncategorized.
  await vi.waitFor(() =>
    expect(
      within(screen.getByLabelText('Category', { selector: '#filter-category' })).getAllByRole(
        'option',
      ).length,
    ).toBeGreaterThan(2),
  );
  return view;
};
const lastList = () => listUrls.at(-1);
const address = () => screen.getByLabelText('Address').textContent;

test('the list starts on this month in Seoul', async () => {
  await show();
  await screen.findByRole('list', { name: 'Entry list' });
  expect(lastList()).toBe('/api/ledger/entries?from=2026-11-01&to=2026-11-30&page=1&size=50');
  expect(screen.getByText('November 2026')).toBeInTheDocument();
  expect(screen.getByText('1 entry')).toBeInTheDocument();
});

test('applied filters go to the address and the request, and survive a reload', async () => {
  const first = await show();
  fireEvent.change(screen.getByLabelText('Start date'), { target: { value: '2026-10-15' } });
  fireEvent.change(screen.getByLabelText('End date'), { target: { value: '2026-11-15' } });
  fireEvent.change(screen.getByLabelText('Kind'), { target: { value: 'expense' } });
  fireEvent.change(screen.getByLabelText('Category', { selector: '#filter-category' }), {
    target: { value: '1' },
  });
  fireEvent.change(screen.getByLabelText('Search'), { target: { value: 'Lunch' } });
  fireEvent.click(screen.getByRole('button', { name: 'Apply' }));

  await vi.waitFor(() =>
    expect(lastList()).toBe(
      `/api/ledger/entries?from=2026-10-15&to=2026-11-15&kind=expense&category=1&q=${encodeURIComponent('Lunch')}&page=1&size=50`,
    ),
  );
  const saved = address();
  expect(saved).toContain('from=2026-10-15');

  // A reload: the same address shows the same filters and asks for the same list.
  first.unmount();
  listUrls = [];
  await show(`/ledger${saved}`);
  expect(screen.getByLabelText('Start date')).toHaveValue('2026-10-15');
  expect(screen.getByLabelText('Search')).toHaveValue('Lunch');
  expect(screen.getByLabelText('Category', { selector: '#filter-category' })).toHaveValue('1');
  expect(screen.getByText('2026-10-15 – 2026-11-15')).toBeInTheDocument();
  await vi.waitFor(() =>
    expect(lastList()).toContain('from=2026-10-15&to=2026-11-15&kind=expense'),
  );
});

test('choosing a kind drops a category of the other kind and offers only its own', async () => {
  await show();
  const category = screen.getByLabelText('Category', { selector: '#filter-category' });
  fireEvent.change(category, { target: { value: '3' } });
  fireEvent.change(screen.getByLabelText('Kind'), { target: { value: 'expense' } });
  expect(category).toHaveValue('');
  expect(
    within(category)
      .getAllByRole('option')
      .map((option) => option.textContent),
  ).toEqual(['All', 'Uncategorized', 'Food', 'Leisure (hidden)']);
});

test('a start after the end is refused before any request', async () => {
  await show();
  await screen.findByRole('list', { name: 'Entry list' });
  const before = listUrls.length;
  fireEvent.change(screen.getByLabelText('Start date'), { target: { value: '2026-11-20' } });
  fireEvent.change(screen.getByLabelText('End date'), { target: { value: '2026-11-10' } });
  fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
  expect(getLive('alert')).toHaveTextContent('Start date is after the end date');
  expect(screen.getByLabelText('Start date')).toHaveAttribute('aria-invalid', 'true');
  expect(listUrls.length).toBe(before);
});

test('the month buttons move by whole months and keep the other filters', async () => {
  await show('/ledger?from=2026-01-01&to=2026-01-31&kind=income');
  fireEvent.click(screen.getByRole('button', { name: 'Previous month' }));
  await screen.findByText('December 2025');
  expect(lastList()).toBe(
    '/api/ledger/entries?from=2025-12-01&to=2025-12-31&kind=income&page=1&size=50',
  );
  fireEvent.click(screen.getByRole('button', { name: 'This month' }));
  await screen.findByText('November 2026');
  fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
  await vi.waitFor(() => expect(address()).toBe('?from=2026-11-01&to=2026-11-30'));
});

test('Reset clears what was typed even when the address already holds this month', async () => {
  await show();
  await screen.findByRole('list', { name: 'Entry list' });
  fireEvent.change(screen.getByLabelText('Search'), { target: { value: 'Coffee' } });
  fireEvent.change(screen.getByLabelText('Start date'), { target: { value: '2026-11-20' } });
  fireEvent.change(screen.getByLabelText('End date'), { target: { value: '2026-11-10' } });
  fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
  expect(getLive('alert')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
  await vi.waitFor(() => expect(address()).toBe('?from=2026-11-01&to=2026-11-30'));
  // Again: now the address already holds the default period, so nothing in it changes.
  fireEvent.change(screen.getByLabelText('Search'), { target: { value: 'Coffee' } });
  fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
  expect(screen.getByLabelText('Search')).toHaveValue('');
  expect(screen.getByLabelText('Start date')).toHaveValue('2026-11-01');
  expect(queryLive('alert')).toBeNull();
});

test('pages: the count, the page number and the next page', async () => {
  answer = (url) => {
    const page = Number(new URL(url, 'http://x').searchParams.get('page'));
    return json({ entries: [entry(page, '2026-11-02')], total: 120, page, pageSize: 50 });
  };
  await show();
  expect(await screen.findByText('Page 1 of 3')).toBeInTheDocument();
  expect(screen.getByText('120 entries')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Previous page' })).toHaveAttribute(
    'aria-disabled',
    'true',
  );
  fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
  expect(await screen.findByText('Page 2 of 3')).toBeInTheDocument();
  expect(lastList()).toContain('&page=2&size=50');
  expect(address()).toContain('page=2');
  // Changing a filter starts again on the first page.
  fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
  expect(await screen.findByText('Page 1 of 3')).toBeInTheDocument();
});

test('no match and a failed load each say so; a failed load can be retried', async () => {
  answer = () => json({ entries: [], total: 0, page: 1, pageSize: 50 });
  await show();
  expect(await screen.findByText('No entries match the filters.')).toBeInTheDocument();

  answer = () => json({ error: 'Start date is after the end date' }, 400);
  fireEvent.click(screen.getByRole('button', { name: 'Previous month' }));
  expect(await screen.findByText('Could not load the entries.')).toBeInTheDocument();
  expect(getLive('alert')).toHaveTextContent('Start date is after the end date');

  answer = () => json({ entries: [entry(4, '2026-10-02')], total: 1, page: 1, pageSize: 50 });
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByRole('list', { name: 'Entry list' })).toHaveTextContent('Entry 4');
});

test('an older answer that arrives last does not replace the list for the current filters', async () => {
  let finishOctober: () => void = () => {};
  answer = (url) => {
    if (url.includes('from=2026-10-01')) {
      return new Promise((resolve) => {
        finishOctober = () =>
          resolve(new Response(JSON.stringify({ entries: [entry(10, '2026-10-02')], total: 1 })));
      });
    }
    return json({ entries: [entry(11, '2026-11-02')], total: 1 });
  };
  await show();
  await screen.findByText('Entry 11');
  fireEvent.click(screen.getByRole('button', { name: 'Previous month' }));
  await vi.waitFor(() => expect(lastList()).toContain('from=2026-10-01'));
  fireEvent.click(screen.getByRole('button', { name: 'This month' }));
  // This month was just loaded, so it shows again from the cache (#213) while October is still on its way.
  await screen.findByText('1 entry');
  finishOctober();
  await vi.waitFor(() => expect(log).toContain('GET 2026-10-01'));
  await act(() => Promise.resolve());
  expect(screen.getByRole('list', { name: 'Entry list' })).toHaveTextContent('Entry 11');
  expect(screen.queryByText('Entry 10')).not.toBeInTheDocument();
});

test('a save that ends after the filters changed reloads the new list, after the save', async () => {
  let finishSave: () => void = () => {};
  write = () =>
    new Promise((resolve) => {
      finishSave = () =>
        resolve(new Response(JSON.stringify({ entry: entry(9, '2026-11-03') }), { status: 201 }));
    });
  await show();
  fireEvent.click(screen.getByRole('button', { name: 'Add entry' }));
  fireEvent.change(screen.getByLabelText('Amount (KRW)'), { target: { value: '9000' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  fireEvent.click(screen.getByRole('button', { name: 'Next month', hidden: true }));
  await vi.waitFor(() => expect(log).toContain('GET 2026-12-01'));
  finishSave();
  await screen.findByText('Expense ₩9,000 recorded');
  // The last load is of December and comes after the save.
  expect(log.slice(log.indexOf('POST done'))).toContain('GET 2026-12-01');
  expect(lastList()).toContain('from=2026-12-01');
});

test('changing the page keeps the page buttons, and focus, while the next page loads', async () => {
  let finishPage2: () => void = () => {};
  answer = (url) => {
    const page = Number(new URL(url, 'http://x').searchParams.get('page'));
    if (page === 2) {
      return new Promise((resolve) => {
        finishPage2 = () =>
          resolve(new Response(JSON.stringify({ entries: [entry(2, '2026-11-01')], total: 60 })));
      });
    }
    return json({ entries: [entry(1, '2026-11-02')], total: 60 });
  };
  await show();
  const next = await screen.findByRole('button', { name: 'Next page' });
  next.focus();
  fireEvent.click(next);
  expect(await screen.findByText('Loading…')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Next page' })).toHaveFocus();
  finishPage2();
  expect(await screen.findByText('Page 2 of 2')).toBeInTheDocument();
  // The last page: unavailable but still focused.
  expect(screen.getByRole('button', { name: 'Next page' })).toHaveAttribute(
    'aria-disabled',
    'true',
  );
  expect(screen.getByRole('button', { name: 'Next page' })).toHaveFocus();
  fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
  expect(address()).toContain('page=2');
});

test('a page past the end goes to the last page', async () => {
  answer = (url) => {
    const page = Number(new URL(url, 'http://x').searchParams.get('page'));
    return json({ entries: page > 1 ? [] : [entry(1, '2026-11-02')], total: 50 });
  };
  await show('/ledger?from=2026-11-01&to=2026-11-30&page=2');
  await vi.waitFor(() => expect(address()).toBe('?from=2026-11-01&to=2026-11-30'));
  expect(await screen.findByText('50 entries')).toBeInTheDocument();
});

test('a category the filter cannot offer is dropped from the address', async () => {
  await show('/ledger?from=2026-11-01&to=2026-11-30&kind=income&category=1');
  await vi.waitFor(() => expect(address()).toBe('?from=2026-11-01&to=2026-11-30&kind=income'));
  expect(screen.getByLabelText('Category', { selector: '#filter-category' })).toHaveValue('');
  await vi.waitFor(() => expect(lastList()).not.toContain('category='));
});

test('a load started before a save that answers last does not hide the saved entry', async () => {
  let finishSave: () => void = () => {};
  write = () =>
    new Promise((resolve) => {
      finishSave = () =>
        resolve(new Response(JSON.stringify({ entry: entry(9, '2026-12-01') }), { status: 201 }));
    });
  let finishBefore: () => void = () => {};
  let decemberLoads = 0;
  answer = (url) => {
    if (!url.includes('from=2026-12-01')) return json({ entries: [], total: 0 });
    decemberLoads += 1;
    if (decemberLoads === 1) {
      // Read before the save committed: without the new entry, and it answers last.
      return new Promise((resolve) => {
        finishBefore = () => resolve(new Response(JSON.stringify({ entries: [], total: 0 })));
      });
    }
    return json({ entries: [entry(9, '2026-12-01')], total: 1 });
  };
  await show();
  fireEvent.click(screen.getByRole('button', { name: 'Add entry' }));
  fireEvent.change(screen.getByLabelText('Amount (KRW)'), { target: { value: '9000' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  fireEvent.click(screen.getByRole('button', { name: 'Next month', hidden: true }));
  await vi.waitFor(() => expect(decemberLoads).toBe(1));
  finishSave();
  await screen.findByText('Entry 9');
  finishBefore();
  await vi.waitFor(() => expect(log.filter((line) => line === 'GET 2026-12-01')).toHaveLength(2));
  expect(screen.getByRole('list', { name: 'Entry list' })).toHaveTextContent('Entry 9');
});

test('a failed page load keeps the page buttons, and focus, next to the message', async () => {
  answer = (url) => {
    const page = Number(new URL(url, 'http://x').searchParams.get('page'));
    return page === 2
      ? json({ error: 'Server error' }, 500)
      : json({ entries: [entry(1, '2026-11-02')], total: 60 });
  };
  await show();
  const next = await screen.findByRole('button', { name: 'Next page' });
  next.focus();
  fireEvent.click(next);
  expect(await screen.findByText('Could not load the entries.')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Next page' })).toHaveFocus();
  expect(screen.queryByText('Loading…')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
});

test('applying filters keeps the summary month (#40) in the address', async () => {
  await show('/ledger?month=2026-09');
  fireEvent.change(screen.getByLabelText('Search'), { target: { value: 'Lunch' } });
  fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
  await vi.waitFor(() => expect(address()).toContain('q='));
  expect(new URLSearchParams(address()).get('month')).toBe('2026-09');
  expect(
    writeFilters(
      readFilters(new URLSearchParams(''), '2026-11-03'),
      new URLSearchParams('month=2026-09&page=3'),
    ).toString(),
  ).toBe('month=2026-09&from=2026-11-01&to=2026-11-30');
});

function MonthButton() {
  const [, setSearchParams] = useSearchParams();
  return (
    <button
      type="button"
      onClick={() =>
        setSearchParams((prev) => {
          const params = new URLSearchParams(prev);
          params.set('month', '2026-09');
          return params;
        })
      }
    >
      Change summary month
    </button>
  );
}

test('changing the summary month (#40) keeps what is typed in the filter form', async () => {
  renderWithQuery(
    <MemoryRouter initialEntries={['/ledger']}>
      <EntryManager />
      <MonthButton />
      <Address />
    </MemoryRouter>,
  );
  await screen.findByRole('list', { name: 'Entry list' });
  fireEvent.change(screen.getByLabelText('Search'), { target: { value: 'Lunch' } });
  fireEvent.change(screen.getByLabelText('Kind'), { target: { value: 'income' } });
  const loads = listUrls.length;
  fireEvent.click(screen.getByRole('button', { name: 'Change summary month' }));
  await vi.waitFor(() => expect(address()).toContain('month=2026-09'));
  expect(screen.getByLabelText('Search')).toHaveValue('Lunch');
  expect(screen.getByLabelText('Kind')).toHaveValue('income');
  // The list does not reload for a key that is not a filter.
  expect(listUrls.length).toBe(loads);
});

test('a month button applies only the month, not what is typed but not applied (#198)', async () => {
  await show('/ledger?from=2026-01-01&to=2026-01-31&kind=income');
  fireEvent.change(screen.getByLabelText('Search'), { target: { value: 'Lunch' } });
  fireEvent.change(screen.getByLabelText('Kind'), { target: { value: 'expense' } });
  fireEvent.click(screen.getByRole('button', { name: 'Previous month' }));
  await screen.findByText('December 2025');
  expect(lastList()).toBe(
    '/api/ledger/entries?from=2025-12-01&to=2025-12-31&kind=income&page=1&size=50',
  );
  expect(address()).toBe('?from=2025-12-01&to=2025-12-31&kind=income');
});

test('quick periods are computed from the server today', () => {
  expect(quickRanges('2026-11-03')).toEqual([
    { id: 'last30', label: 'Last 30 days', from: '2026-10-05', to: '2026-11-03' },
    { id: 'year', label: 'This year', from: '2026-01-01', to: '2026-12-31' },
    { id: 'all', label: 'All time', from: '', to: '' },
  ]);
  expect(quickRanges('2028-03-01')[0]).toMatchObject({ from: '2028-02-01' });
  expect(wholeMonth({ from: '2026-11-01', to: '2026-11-30' })).toBe('2026-11');
  expect(wholeMonth({ from: '2026-11-01', to: '2026-11-15' })).toBe('');
  expect(wholeMonth({ from: '', to: '' })).toBe('');
});

test('a quick period applies at once, keeps the other filters and shows as pressed', async () => {
  await show('/ledger?from=2026-11-01&to=2026-11-30&kind=income');
  const chip = (name: string) => screen.getByRole('button', { name });
  expect(chip('Last 30 days')).toHaveAttribute('aria-pressed', 'false');
  fireEvent.click(chip('Last 30 days'));
  await vi.waitFor(() =>
    expect(lastList()).toBe(
      '/api/ledger/entries?from=2026-10-05&to=2026-11-03&kind=income&page=1&size=50',
    ),
  );
  expect(chip('Last 30 days')).toHaveAttribute('aria-pressed', 'true');
  expect(chip('This year')).toHaveAttribute('aria-pressed', 'false');
  fireEvent.click(chip('This year'));
  await vi.waitFor(() => expect(address()).toBe('?from=2026-01-01&to=2026-12-31&kind=income'));
  expect(chip('This year')).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(chip('All time'));
  await vi.waitFor(() => expect(address()).toBe('?from=&to=&kind=income'));
  expect(chip('All time')).toHaveAttribute('aria-pressed', 'true');
  expect(lastList()).toBe('/api/ledger/entries?kind=income&page=1&size=50');
});

test('the month picker applies a whole month and keeps the other filters', async () => {
  await show('/ledger?from=2026-11-01&to=2026-11-30&kind=expense&q=Lunch');
  const picker = screen.getByLabelText('Month');
  expect(picker).toHaveAttribute('type', 'month');
  expect(picker).toHaveValue('2026-11');
  fireEvent.change(picker, { target: { value: '2026-02' } });
  await vi.waitFor(() =>
    expect(address()).toBe('?from=2026-02-01&to=2026-02-28&kind=expense&q=Lunch'),
  );
  expect(screen.getByLabelText('Month')).toHaveValue('2026-02');
  expect(screen.getByLabelText('Start date')).toHaveValue('2026-02-01');
});

test('applied filters are chips that remove one filter at once', async () => {
  await show('/ledger?from=2026-10-01&to=2026-11-15&kind=expense&category=1&q=Lunch');
  const chips = within(screen.getByRole('list', { name: 'Applied filters' }));
  expect(chips.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
    'Period: 2026-10-01 – 2026-11-15',
    'Expense',
    'Food',
    'Search: Lunch',
  ]);
  fireEvent.click(chips.getByRole('button', { name: 'Remove filter Expense' }));
  await vi.waitFor(() =>
    expect(address()).toBe('?from=2026-10-01&to=2026-11-15&category=1&q=Lunch'),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Remove filter Food' }));
  await vi.waitFor(() => expect(address()).toBe('?from=2026-10-01&to=2026-11-15&q=Lunch'));
  fireEvent.click(screen.getByRole('button', { name: 'Remove filter Lunch' }));
  await vi.waitFor(() => expect(address()).toBe('?from=2026-10-01&to=2026-11-15'));
  fireEvent.click(screen.getByRole('button', { name: 'Remove filter 2026-10-01 – 2026-11-15' }));
  await vi.waitFor(() => expect(address()).toBe('?from=2026-11-01&to=2026-11-30'));
  // The current month with nothing else: no chips at all.
  expect(screen.queryByRole('list', { name: 'Applied filters' })).not.toBeInTheDocument();
});

test('on a phone the form hides behind a Filters button that shows the applied count', async () => {
  await show('/ledger?from=2026-11-01&to=2026-11-30&kind=income');
  const button = screen.getByRole('button', { name: 'Filters (1)' });
  const form = screen.getByRole('form', { name: 'Entry filters' });
  expect(button).toHaveAttribute('aria-controls', form.id);
  expect(button).toHaveAttribute('aria-expanded', 'false');
  expect(form).toHaveClass('hidden', 'sm:grid');
  fireEvent.click(button);
  expect(button).toHaveAttribute('aria-expanded', 'true');
  expect(form).not.toHaveClass('hidden');
  expect(form).toHaveClass('grid');
  fireEvent.click(button);
  expect(form).toHaveClass('hidden');
});

test('the Filters button has no count when nothing but this month is applied', async () => {
  await show();
  expect(screen.getByRole('button', { name: 'Filters' })).toBeInTheDocument();
});
