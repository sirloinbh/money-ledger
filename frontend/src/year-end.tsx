import { useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useRef, useState } from 'react';

import { Button } from './components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from './components/ui/card';
import { ConfirmDialog } from './components/ui/confirm-dialog';
import { Input } from './components/ui/input';
import { Label } from './components/ui/label';
import { NativeSelect } from './components/ui/native-select';
import { Notice } from './components/ui/notice';
import { formatWon, wonFromDigits } from './format';
import { refreshLedger } from './ledger-query';
import { serviceToday } from './lib/format';
import { apiKey, type ApiRequest, useApiMutation, useApiQuery } from './lib/query';
import { useNotice } from './lib/use-notice';
import { useLoadError } from './query-reads';

// #392 The year-end tax settlement result of a tax year: the figures, the refund or extra tax (posted by the server
// as an entry in the payment month), and the comparison with the payslips and the card deduction estimate.

type Settlement = {
  year: number;
  totalSalary: number;
  determinedTax: number;
  withheldTax: number;
  result: number;
  kind: 'refund' | 'extra' | 'none';
  payMonth: string;
  payDate: string;
  note: string;
};
type YearEnd = {
  year: number;
  settlement: Settlement | null;
  comparison: {
    payslips: { count: number; totalPay: number; withheldTax: number } | null;
    salaryDifference: number | null;
    withheldTaxDifference: number | null;
    cardDeduction: number | null;
  };
};

const basePath = '/api/ledger/settlements';
const digits = (text: string) => text.replaceAll(',', '').trim();
const signed = (amount: number) =>
  amount === 0 ? formatWon(0) : `${amount > 0 ? '+' : '-'}${formatWon(Math.abs(amount))}`;

export function YearEndSettlement() {
  const client = useQueryClient();
  const today = serviceToday();
  const thisYear = Number(today.slice(0, 4));
  const lastYear = thisYear - 1;
  const [year, setYear] = useState(lastYear);
  const [form, setForm] = useState({
    totalSalary: '',
    determinedTax: '',
    withheldTax: '',
    payMonth: '',
    note: '',
  });
  const [busy, setBusy] = useState(false);
  const key = apiKey('/api/ledger', 'settlements', String(year));
  const read = useApiQuery<YearEnd>(key, `${basePath}?year=${year}`);
  // Last year's record decides the January to March reminder, whichever year is shown.
  const last = useApiQuery<YearEnd>(
    apiKey('/api/ledger', 'settlements', String(lastYear)),
    `${basePath}?year=${lastYear}`,
  );
  const write = useApiMutation<unknown, ApiRequest>((request) => request);
  const notice = useNotice();
  // Focus goes here when a delete question closes: the row that held the button may be gone.
  const sectionTitle = useRef<HTMLHeadingElement>(null);
  const { error: showError, status: showStatus } = notice;
  useLoadError(read.error, showError, 'Could not load the year-end settlement');
  const data = read.data;
  const saved = data?.settlement ?? null;
  const set = (patch: Partial<typeof form>) => setForm((current) => ({ ...current, ...patch }));

  const choose = (value: number) => {
    setYear(value);
    setForm({ totalSalary: '', determinedTax: '', withheldTax: '', payMonth: '', note: '' });
  };

  const edit = () => {
    if (!saved) return;
    setForm({
      totalSalary: String(saved.totalSalary),
      determinedTax: String(saved.determinedTax),
      withheldTax: String(saved.withheldTax),
      payMonth: saved.payMonth,
      note: saved.note,
    });
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const totalSalary = wonFromDigits(digits(form.totalSalary));
    const determinedTax = wonFromDigits(digits(form.determinedTax));
    const withheldTax = wonFromDigits(digits(form.withheldTax));
    const refuse = (label: string) => showError(`Enter the ${label} as a whole number of won`);
    if (totalSalary === undefined) return refuse('total salary');
    if (determinedTax === undefined) return refuse('determined tax');
    if (withheldTax === undefined) return refuse('withheld tax');
    setBusy(true);
    try {
      await write.mutateAsync({
        path: basePath,
        method: 'PUT',
        body: {
          year,
          totalSalary,
          determinedTax,
          withheldTax,
          payMonth: form.payMonth,
          note: form.note,
        },
      });
      showStatus(`Saved the ${year} settlement`);
      await refreshLedger(client, key);
    } catch (cause) {
      showError(cause, 'Could not save the settlement');
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (busy || !saved) return;
    setBusy(true);
    try {
      await write.mutateAsync({ path: `${basePath}/${year}`, method: 'DELETE' });
      showStatus(`Deleted the ${year} settlement and its entry`);
      await refreshLedger(client, key);
    } catch (cause) {
      showError(cause, 'Could not delete the settlement');
    } finally {
      setBusy(false);
    }
  };

  const comparison = data?.comparison;
  const reminder =
    Number(today.slice(5, 7)) <= 3 && last.data !== undefined && last.data.settlement === null;
  const fields = [
    ['year-end-salary', 'Total salary', 'totalSalary'],
    ['year-end-determined', 'Determined tax', 'determinedTax'],
    ['year-end-withheld', 'Tax already withheld', 'withheldTax'],
  ] as const;
  return (
    <section aria-labelledby="year-end-title" className="flex flex-col gap-4">
      <Card>
        <CardHeader>
          <CardTitle
            asHeading="h2"
            id="year-end-title"
            ref={sectionTitle}
            tabIndex={-1}
            className="outline-none"
          >
            Year-end settlement
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <Notice id="year-end-notice" notice={notice.notice} />
          {reminder ? (
            <p role="status" className="rounded-xl border p-3">
              No year-end settlement is saved for {lastYear}.
            </p>
          ) : null}
          <div className="flex flex-col gap-2 sm:max-w-xs">
            <Label htmlFor="year-end-year">Tax year</Label>
            <NativeSelect
              id="year-end-year"
              value={year}
              onChange={(event) => choose(Number(event.target.value))}
            >
              {[lastYear, thisYear, lastYear - 1].map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </NativeSelect>
          </div>
          {!data ? (
            notice.notice?.kind === 'error' ? null : (
              <p role="status" className="text-body-sm text-muted-foreground">
                Loading the settlement
              </p>
            )
          ) : (
            <>
              {saved ? (
                <dl className="grid gap-x-6 gap-y-2 rounded-xl border p-4 sm:grid-cols-2">
                  <div className="flex justify-between gap-4">
                    <dt>
                      {saved.kind === 'refund'
                        ? 'Refund'
                        : saved.kind === 'extra'
                          ? 'Extra tax'
                          : 'Result'}
                    </dt>
                    <dd className="font-medium tabular-nums">
                      {formatWon(Math.abs(saved.result))}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-4">
                    <dt>Paid in</dt>
                    <dd className="tabular-nums">{saved.payDate}</dd>
                  </div>
                  <div className="flex justify-between gap-4">
                    <dt>Determined tax</dt>
                    <dd className="tabular-nums">{formatWon(saved.determinedTax)}</dd>
                  </div>
                  <div className="flex justify-between gap-4">
                    <dt>Withheld tax</dt>
                    <dd className="tabular-nums">{formatWon(saved.withheldTax)}</dd>
                  </div>
                  {saved.note ? <p className="sm:col-span-2">{saved.note}</p> : null}
                  <div className="flex gap-2 sm:col-span-2">
                    <Button type="button" variant="outline" onClick={edit}>
                      Edit
                    </Button>
                    <ConfirmDialog
                      title={`Delete the ${saved.year} settlement?`}
                      description={
                        saved.kind === 'none'
                          ? undefined
                          : 'The entry it added to the ledger is deleted too.'
                      }
                      onConfirm={remove}
                      returnFocusRef={sectionTitle}
                      trigger={
                        <Button type="button" variant="outline">
                          Delete
                        </Button>
                      }
                    />
                  </div>
                </dl>
              ) : (
                <p className="text-body-sm text-muted-foreground">
                  No settlement saved for {year}.
                </p>
              )}
              <dl className="grid gap-x-6 gap-y-2 rounded-xl border p-4 sm:grid-cols-2">
                <div className="flex justify-between gap-4">
                  <dt>Withheld tax in payslips</dt>
                  <dd className="tabular-nums">
                    {comparison?.payslips ? formatWon(comparison.payslips.withheldTax) : '—'}
                  </dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt>Difference to the settlement</dt>
                  <dd className="tabular-nums">
                    {comparison?.withheldTaxDifference != null
                      ? signed(comparison.withheldTaxDifference)
                      : '—'}
                  </dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt>Gross pay in payslips</dt>
                  <dd className="tabular-nums">
                    {comparison?.payslips ? formatWon(comparison.payslips.totalPay) : '—'}
                  </dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt>Difference to the settlement</dt>
                  <dd className="tabular-nums">
                    {comparison?.salaryDifference != null
                      ? signed(comparison.salaryDifference)
                      : '—'}
                  </dd>
                </div>
                <div className="flex justify-between gap-4 sm:col-span-2">
                  <dt>Card deduction estimate</dt>
                  <dd className="tabular-nums">
                    {comparison?.cardDeduction != null ? formatWon(comparison.cardDeduction) : '—'}
                  </dd>
                </div>
              </dl>
            </>
          )}
          <form onSubmit={(event) => void save(event)} className="flex flex-col gap-4">
            <h3 className="text-body font-medium">
              {saved ? `Edit the ${year} settlement` : `Record the ${year} settlement`}
            </h3>
            <div className="grid gap-4 sm:grid-cols-3">
              {fields.map(([id, label, name]) => (
                <div key={id} className="flex flex-col gap-2">
                  <Label htmlFor={id}>{label}</Label>
                  <Input
                    id={id}
                    inputMode="numeric"
                    autoComplete="off"
                    value={form[name]}
                    onChange={(event) => set({ [name]: event.target.value })}
                  />
                </div>
              ))}
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-2">
                <Label htmlFor="year-end-month">Payment month</Label>
                <Input
                  id="year-end-month"
                  type="month"
                  value={form.payMonth}
                  onChange={(event) => set({ payMonth: event.target.value })}
                />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="year-end-note">Deductions to remember (optional)</Label>
                <Input
                  id="year-end-note"
                  maxLength={500}
                  value={form.note}
                  onChange={(event) => set({ note: event.target.value })}
                />
              </div>
            </div>
            <div>
              <Button type="submit" aria-busy={busy || undefined}>
                {busy ? 'Saving…' : 'Save settlement'}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </section>
  );
}
