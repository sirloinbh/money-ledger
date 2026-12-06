import { fireEvent, render, screen, within } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { EntryForm } from './entry-form';
import { type Category, type Draft, emptyDraft } from './entry-model';

// #454 The entry sheet: the masked amount, the quick date chips, the recent categories and the pinned actions.

const food: Category = { id: 1, kind: 'expense', name: 'Food', hidden: false };
const leisure: Category = { id: 2, kind: 'expense', name: 'Leisure', hidden: false };

beforeEach(() => {
  // 2026-11-03 00:30 in Seoul is still 2026-11-02 in UTC.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-02T15:30:00Z'));
});

afterEach(() => {
  vi.useRealTimers();
});

function renderForm(patch: Partial<Draft> = {}, recent: Category[] = []) {
  const changes: Partial<Draft>[] = [];
  const onCancel = vi.fn();
  const onSubmit = vi.fn((event: { preventDefault: () => void }) => event.preventDefault());
  render(
    <EntryForm
      presentation="sheet"
      draft={{ ...emptyDraft(), ...patch }}
      editing={undefined}
      invalid={undefined}
      busy={false}
      choices={[food, leisure]}
      recent={recent}
      stale={false}
      categoryId=""
      merchants={[]}
      dateRef={createRef<HTMLInputElement>()}
      onChange={(next) => changes.push(next)}
      onClearInvalid={() => undefined}
      onSubmit={onSubmit}
      onCancel={onCancel}
    />,
  );
  return { changes, onCancel, onSubmit };
}

test('the form opens as a dialog with Save and Cancel in its footer', () => {
  const { onSubmit, onCancel } = renderForm();
  const dialog = screen.getByRole('dialog', { name: 'New entry' });
  expect(within(dialog).getByRole('form', { name: 'New entry' })).toBeInTheDocument();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
  expect(onSubmit).toHaveBeenCalledTimes(1);
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  expect(onCancel).toHaveBeenCalledTimes(1);
});

test('the amount shows thousands separators and the draft keeps plain digits', () => {
  const { changes } = renderForm({ amount: '12000' });
  const amount = screen.getByLabelText('Amount (KRW)');
  expect(amount).toHaveValue('12,000');
  expect(screen.getByText('₩12,000')).toBeInTheDocument();
  fireEvent.change(amount, { target: { value: '120,000' } });
  fireEvent.change(amount, { target: { value: '12.5' } });
  expect(changes).toEqual([{ amount: '120000' }, { amount: '12.5' }]);
});

test('text that is not a whole number is shown as typed, without a won line', () => {
  renderForm({ amount: '12.5' });
  expect(screen.getByLabelText('Amount (KRW)')).toHaveValue('12.5');
  expect(screen.queryByText(/^₩/)).toBeNull();
});

test('the date chips set today and yesterday, and mark the one that matches', () => {
  const { changes } = renderForm({ date: '2026-11-02' });
  expect(screen.getByRole('radio', { name: 'Yesterday' })).toBeChecked();
  expect(screen.getByRole('radio', { name: 'Today' })).not.toBeChecked();
  fireEvent.click(screen.getByRole('radio', { name: 'Today' }));
  expect(changes).toEqual([{ date: '2026-11-03' }]);
});

test('a date that is neither marks "Pick a date" and the date field stays editable', () => {
  const { changes } = renderForm({ date: '2026-10-20' });
  expect(screen.getByRole('radio', { name: 'Pick a date' })).toBeChecked();
  fireEvent.click(screen.getByRole('radio', { name: 'Yesterday' }));
  expect(changes).toEqual([{ date: '2026-11-02' }]);
  fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-10-21' } });
  expect(changes.at(-1)).toEqual({ date: '2026-10-21' });
});

test('recent categories come first in their own group, and all categories follow', () => {
  renderForm({}, [leisure]);
  const select = screen.getByLabelText('Category', { selector: '#entry-category' });
  const groups = within(select).getAllByRole('group');
  expect(groups.map((group) => group.getAttribute('label'))).toEqual(['Recent', 'All categories']);
  expect(
    within(select)
      .getAllByRole('option')
      .map((option) => option.textContent),
  ).toEqual(['Uncategorized', 'Leisure', 'Food', 'Leisure']);
});

test('without recent categories the list is flat', () => {
  renderForm();
  const select = screen.getByLabelText('Category', { selector: '#entry-category' });
  expect(within(select).queryAllByRole('group')).toHaveLength(0);
});

test('the split section is a disclosure that starts open', () => {
  renderForm({
    amount: '30000',
    splits: [
      { categoryId: '1', amount: '10000' },
      { categoryId: '', amount: '' },
    ],
  });
  const summary = screen.getByText('Split into 2 parts');
  expect(summary.closest('details')).toHaveAttribute('open');
  expect(screen.getByLabelText('Part 1 amount')).toHaveValue('10000');
});
