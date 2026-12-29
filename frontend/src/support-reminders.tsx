import { useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useRef, useState } from 'react';

import { Button } from './components/ui/button';
import { ConfirmDialog } from './components/ui/confirm-dialog';
import { Input } from './components/ui/input';
import { Label } from './components/ui/label';
import { NativeSelect } from './components/ui/native-select';
import { formatWon, wonFromDigits } from './format';
import { refreshLedger } from './ledger-query';
import { apiKey, type ApiRequest, useApiMutation, useApiQuery } from './lib/query';
import { useLoadError } from './query-reads';

// #432 Expected support payments entered by hand, shown for the chosen year with their state: paid (a deposit marked
// as support with the same program name arrived), due (this month), missed (the month passed) or upcoming.

type Reminder = {
  id: number;
  name: string;
  month: number;
  amount: number | null;
  note: string;
  active: boolean;
  paidAmount: number | null;
  state: 'paid' | 'due' | 'missed' | 'upcoming' | 'inactive';
};

const stateText: Record<Reminder['state'], string> = {
  paid: 'Paid',
  due: 'Due this month',
  missed: 'Missed',
  upcoming: 'Upcoming',
  inactive: 'Turned off',
};
const basePath = '/api/ledger/support/reminders';

export function SupportReminders({
  year,
  showError,
  showStatus,
}: {
  year: number;
  showError: (cause: unknown, fallback?: string) => void;
  showStatus: (message: string) => void;
}) {
  const client = useQueryClient();
  const read = useApiQuery<{ reminders: Reminder[] }>(
    apiKey('/api/ledger', 'support', 'reminders', String(year)),
    `${basePath}?year=${year}`,
  );
  const write = useApiMutation<unknown, ApiRequest>((request) => request);
  const [form, setForm] = useState({ name: '', month: '3', amount: '' });
  const [busy, setBusy] = useState(false);
  // Focus goes here when a delete question closes: the row that held the button may be gone.
  const sectionTitle = useRef<HTMLHeadingElement>(null);
  useLoadError(read.error, showError, 'Could not load the expected payments');

  const run = async (request: ApiRequest, done: string, failed: string) => {
    if (busy) return false;
    setBusy(true);
    try {
      await write.mutateAsync(request);
      showStatus(done);
      await refreshLedger(client);
      return true;
    } catch (cause) {
      showError(cause, failed);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const add = async (event: FormEvent) => {
    event.preventDefault();
    const text = form.amount.replaceAll(',', '').trim();
    const amount = text === '' ? null : wonFromDigits(text);
    if (amount === undefined) {
      showError('Enter the amount as a whole number of won');
      return;
    }
    const saved = await run(
      {
        path: basePath,
        method: 'POST',
        body: { name: form.name, month: Number(form.month), amount },
      },
      `Added the expected payment ${form.name.trim()}`,
      'Could not add the expected payment',
    );
    if (saved) setForm({ name: '', month: form.month, amount: '' });
  };

  const toggle = (reminder: Reminder) =>
    run(
      {
        path: `${basePath}/${reminder.id}`,
        method: 'PUT',
        body: {
          name: reminder.name,
          month: reminder.month,
          amount: reminder.amount,
          note: reminder.note,
          active: !reminder.active,
        },
      },
      reminder.active ? 'Turned the reminder off' : 'Turned the reminder on',
      'Could not change the reminder',
    );
  const remove = (reminder: Reminder) =>
    run(
      { path: `${basePath}/${reminder.id}`, method: 'DELETE' },
      `Deleted the expected payment ${reminder.name}`,
      'Could not delete the expected payment',
    );

  const reminders = read.data?.reminders ?? [];
  return (
    <div className="flex flex-col gap-3 border-t pt-4">
      <h3 ref={sectionTitle} tabIndex={-1} className="font-medium outline-none">
        Expected payments
      </h3>
      {read.data && reminders.length === 0 ? (
        <p className="text-body-sm text-muted-foreground">No expected payments yet.</p>
      ) : null}
      <ul className="flex flex-col gap-2" aria-label="Expected payments">
        {reminders.map((reminder) => (
          <li key={reminder.id} className="flex flex-wrap items-center justify-between gap-2">
            <span>
              {reminder.name}, month {reminder.month}
              {reminder.amount === null ? '' : `, ${formatWon(reminder.amount)}`}:{' '}
              <strong>{stateText[reminder.state]}</strong>
              {reminder.paidAmount === null ? '' : ` ${formatWon(reminder.paidAmount)}`}
            </span>
            <span className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                aria-label={`${reminder.active ? 'Turn off' : 'Turn on'} ${reminder.name}`}
                onClick={() => void toggle(reminder)}
              >
                {reminder.active ? 'Turn off' : 'Turn on'}
              </Button>
              <ConfirmDialog
                title={`Delete the expected payment ${reminder.name}?`}
                onConfirm={() => remove(reminder)}
                returnFocusRef={sectionTitle}
                trigger={
                  <Button
                    type="button"
                    variant="outline"
                    disabled={busy}
                    aria-label={`Delete ${reminder.name}`}
                  >
                    Delete
                  </Button>
                }
              />
            </span>
          </li>
        ))}
      </ul>
      <form
        className="grid gap-3 sm:grid-cols-4 sm:items-end"
        onSubmit={(event) => void add(event)}
      >
        <div className="flex flex-col gap-2">
          <Label htmlFor="reminder-name">Expected payment</Label>
          <Input
            id="reminder-name"
            value={form.name}
            maxLength={100}
            onChange={(event) => setForm({ ...form, name: event.target.value })}
          />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="reminder-month">Month</Label>
          <NativeSelect
            id="reminder-month"
            value={form.month}
            onChange={(event) => setForm({ ...form, month: event.target.value })}
          >
            {Array.from({ length: 12 }, (_, index) => (
              <option key={index + 1} value={String(index + 1)}>
                {index + 1}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="reminder-amount">Amount (optional)</Label>
          <Input
            id="reminder-amount"
            inputMode="numeric"
            value={form.amount}
            onChange={(event) => setForm({ ...form, amount: event.target.value })}
          />
        </div>
        <Button type="submit" disabled={busy}>
          Add expected payment
        </Button>
      </form>
    </div>
  );
}
