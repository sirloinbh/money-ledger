import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, test, vi } from 'vitest';

import { EntryList } from './entry-list';
import { type Entry } from './entry-model';

const entry = (id: number, date: string, kind: Entry['kind'], amount: number): Entry => ({
  id,
  date,
  kind,
  amount,
  categoryId: null,
  categoryName: null,
  merchant: `Shop ${id}`,
  memo: '',
  paymentMethod: null,
  splits: [],
});

const noop = () => undefined;
const props = {
  loading: false,
  total: 0,
  failed: false,
  onRetry: noop,
  page: 1,
  onPage: noop,
  onEdit: noop,
  onDelete: noop,
};

test('rows are grouped by day under a header with that day income and spending', () => {
  const entries = [
    entry(1, '2026-11-02', 'expense', 3000),
    entry(2, '2026-11-02', 'expense', 2000),
    entry(3, '2026-11-02', 'income', 10000),
    entry(4, '2026-11-01', 'expense', 700),
  ];
  render(<EntryList {...props} entries={entries} total={4} />);
  const headings = screen.getAllByRole('heading', { level: 3 });
  expect(headings.map((heading) => heading.textContent)).toEqual(['2026-11-02', '2026-11-01']);
  const first = headings[0]?.parentElement;
  expect(first).toHaveTextContent('Income +₩10,000');
  expect(first).toHaveTextContent('Expense -₩5,000');
  expect(headings[1]?.parentElement).not.toHaveTextContent('Income');
  // Only the entries are list items; the day headers are not.
  expect(
    within(screen.getByRole('list', { name: 'Entry list' })).getAllByRole('listitem'),
  ).toHaveLength(4);
});

test('the first load shows a busy skeleton list with a screen reader label', () => {
  const { container } = render(<EntryList {...props} entries={undefined} />);
  expect(screen.getByText('Loading entries')).toBeInTheDocument();
  expect(container.querySelector('[aria-busy="true"] [data-slot="skeleton-list"]')).not.toBeNull();
  expect(screen.queryByRole('list', { name: 'Entry list' })).toBeNull();
});

test('no result for the filters says so and Clear filters clears them', () => {
  const onClearFilters = vi.fn();
  render(<EntryList {...props} entries={[]} onClearFilters={onClearFilters} />);
  expect(
    screen.getByRole('heading', { name: 'No entries match the filters.' }),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
  expect(onClearFilters).toHaveBeenCalledOnce();
});

test('an empty ledger without filters has no Clear filters button', () => {
  render(<EntryList {...props} entries={[]} />);
  expect(screen.getByRole('heading', { name: 'No entries yet' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Clear filters' })).toBeNull();
});

test('the list stays busy and keeps its page buttons while the next page loads', () => {
  const entries = [entry(1, '2026-11-02', 'expense', 3000)];
  const { container } = render(
    <EntryList {...props} entries={entries} total={120} loading page={2} />,
  );
  expect(container.firstElementChild).toHaveAttribute('aria-busy', 'true');
  expect(screen.getByRole('button', { name: 'Next page' })).toBeInTheDocument();
});

test('Delete and Edit stay visible on every row and Delete asks nothing first', () => {
  const onDelete = vi.fn();
  const entries = [entry(1, '2026-11-02', 'expense', 3000)];
  render(<EntryList {...props} entries={entries} total={1} onDelete={onDelete} />);
  fireEvent.click(screen.getByRole('button', { name: /^Delete 2026-11-02/ }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(onDelete).toHaveBeenCalledWith(entries[0]);
  expect(screen.getByRole('button', { name: /^Edit 2026-11-02/ })).toBeInTheDocument();
});
