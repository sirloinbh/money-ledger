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
import { useCreateKey } from './lib/create-key';
import { serviceToday } from './lib/format';
import { apiKey, type ApiRequest, useApiMutation, useApiQuery } from './lib/query';
import { useNotice } from './lib/use-notice';
import { useLoadError } from './query-reads';

// #391 Monthly payslips: gross pay, the deductions and a bonus, and the net pay. Saving one posts the net pay as a
// salary income entry for the pay month (the server does it). The year-to-date totals feed the card deduction.

type Line = {
  id: number;
  kind: 'deduction' | 'bonus';
  code: string;
  name: string | null;
  amount: number;
};
type Payslip = {
  id: number;
  payMonth: string;
  payDate: string;
  grossPay: number;
  totalPay: number;
  netPay: number;
  lines: Line[];
};
type Payslips = {
  year: number;
  payslips: Payslip[];
  yearToDate: {
    count: number;
    totalPay: number;
    tax: number;
    insurance: number;
    deductions: number;
    netPay: number;
  };
};

const basePath = '/api/ledger/payslips';

const standard = [
  ['income_tax', 'Income tax'],
  ['local_income_tax', 'Local income tax'],
  ['national_pension', 'National pension'],
  ['health_insurance', 'Health insurance'],
  ['long_term_care', 'Long-term care'],
  ['employment_insurance', 'Employment insurance'],
] as const;

type Form = {
  id: number | null;
  payMonth: string;
  payDate: string;
  gross: string;
  amounts: Record<string, string>;
  otherName: string;
  otherAmount: string;
  bonusName: string;
  bonusAmount: string;
};

const emptyForm = (month: string): Form => ({
  id: null,
  payMonth: month,
  payDate: '',
  gross: '',
  amounts: {},
  otherName: '',
  otherAmount: '',
  bonusName: '',
  bonusAmount: '',
});

const digits = (text: string) => text.replaceAll(',', '').trim();

export function Payslips() {
  const client = useQueryClient();
  const today = serviceToday();
  const thisYear = Number(today.slice(0, 4));
  const [year, setYear] = useState(thisYear);
  const [form, setForm] = useState<Form>(() => emptyForm(today.slice(0, 7)));
  const [busy, setBusy] = useState(false);
  const key = apiKey('/api/ledger', 'payslips', String(year));
  const read = useApiQuery<Payslips>(key, `${basePath}?year=${year}`);
  const createKey = useCreateKey();
  const write = useApiMutation<unknown, ApiRequest>(createKey.keyed, {
    onSuccess: createKey.done,
  });
  const notice = useNotice();
  // Focus goes here when a delete question closes: the row that held the button may be gone.
  const sectionTitle = useRef<HTMLHeadingElement>(null);
  const { error: showError, status: showStatus } = notice;
  useLoadError(read.error, showError, 'Could not load the payslips');
  const data = read.data;

  const set = (patch: Partial<Form>) => setForm((current) => ({ ...current, ...patch }));
  const amountOf = (text: string) => (digits(text) === '' ? 0 : wonFromDigits(digits(text)));

  // The lines as the server takes them, or the first problem with the typed amounts.
  const build = () => {
    const lines: { kind: string; code: string; name?: string; amount: number }[] = [];
    for (const [code, label] of standard) {
      const amount = amountOf(form.amounts[code] ?? '');
      if (amount === undefined) return `Enter ${label.toLowerCase()} as a whole number of won`;
      if (amount > 0) lines.push({ kind: 'deduction', code, amount });
    }
    for (const [kind, name, text] of [
      ['deduction', form.otherName, form.otherAmount],
      ['bonus', form.bonusName, form.bonusAmount],
    ] as const) {
      const amount = amountOf(text);
      if (amount === undefined) return `Enter the ${kind} as a whole number of won`;
      if (amount > 0) {
        if (!name.trim()) return `Name the ${kind}`;
        lines.push({ kind, code: 'other', name: name.trim(), amount });
      }
    }
    const gross = amountOf(form.gross);
    if (gross === undefined) return 'Enter the gross pay as a whole number of won';
    return { gross, lines };
  };

  const built = build();
  const net =
    typeof built === 'string'
      ? null
      : built.lines.reduce(
          (sum, line) => sum + (line.kind === 'bonus' ? line.amount : -line.amount),
          built.gross,
        );

  const reset = () => setForm(emptyForm(today.slice(0, 7)));

  const edit = (payslip: Payslip) => {
    const amounts: Record<string, string> = {};
    const next = emptyForm(payslip.payMonth);
    for (const line of payslip.lines) {
      if (line.code !== 'other') amounts[line.code] = String(line.amount);
      else if (line.kind === 'bonus') {
        next.bonusName = line.name ?? '';
        next.bonusAmount = String(line.amount);
      } else {
        next.otherName = line.name ?? '';
        next.otherAmount = String(line.amount);
      }
    }
    setForm({
      ...next,
      id: payslip.id,
      payDate: payslip.payDate,
      gross: String(payslip.grossPay),
      amounts,
    });
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (typeof built === 'string') {
      showError(built);
      return;
    }
    if (net === null || net < 1) {
      showError('The net pay must be more than ₩0');
      return;
    }
    setBusy(true);
    try {
      await write.mutateAsync({
        path: form.id === null ? basePath : `${basePath}/${form.id}`,
        method: form.id === null ? 'POST' : 'PUT',
        body: {
          payMonth: form.payMonth,
          ...(form.payDate ? { payDate: form.payDate } : {}),
          grossPay: built.gross,
          netPay: net,
          lines: built.lines,
        },
      });
      showStatus(`Saved the ${form.payMonth} payslip`);
      setYear(Number(form.payMonth.slice(0, 4)));
      reset();
      await refreshLedger(client, key);
    } catch (cause) {
      showError(cause, 'Could not save the payslip');
    } finally {
      setBusy(false);
    }
  };

  const remove = async (payslip: Payslip) => {
    if (busy) return;
    setBusy(true);
    try {
      await write.mutateAsync({ path: `${basePath}/${payslip.id}`, method: 'DELETE' });
      showStatus(`Deleted the ${payslip.payMonth} payslip and its salary entry`);
      if (form.id === payslip.id) reset();
      await refreshLedger(client, key);
    } catch (cause) {
      showError(cause, 'Could not delete the payslip');
    } finally {
      setBusy(false);
    }
  };

  const totals = data?.yearToDate;
  return (
    <section aria-labelledby="payslips-title" className="flex flex-col gap-4">
      <Card>
        <CardHeader>
          <CardTitle
            asHeading="h2"
            id="payslips-title"
            ref={sectionTitle}
            tabIndex={-1}
            className="outline-none"
          >
            Payslips
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <Notice id="payslips-notice" notice={notice.notice} />
          <div className="flex flex-col gap-2 sm:max-w-xs">
            <Label htmlFor="payslips-year">Year</Label>
            <NativeSelect
              id="payslips-year"
              value={year}
              onChange={(event) => setYear(Number(event.target.value))}
            >
              {[thisYear, thisYear - 1].map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </NativeSelect>
          </div>
          {!data ? (
            notice.notice?.kind === 'error' ? null : (
              <p role="status" className="text-body-sm text-muted-foreground">
                Loading the payslips
              </p>
            )
          ) : (
            <>
              <dl className="grid gap-x-6 gap-y-2 rounded-xl border p-4 sm:grid-cols-2">
                {[
                  ['Gross pay to date', totals?.totalPay],
                  ['Tax to date', totals?.tax],
                  ['Insurance to date', totals?.insurance],
                  ['Net pay to date', totals?.netPay],
                ].map(([label, value]) => (
                  <div key={label as string} className="flex justify-between gap-4">
                    <dt>{label}</dt>
                    <dd className="tabular-nums">{formatWon(value as number)}</dd>
                  </div>
                ))}
              </dl>
              {data.payslips.length === 0 ? (
                <p className="text-body-sm text-muted-foreground">No payslips for {year}.</p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {data.payslips.map((payslip) => (
                    <li
                      key={payslip.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3"
                    >
                      <div className="flex flex-col">
                        <span className="font-medium">{payslip.payMonth}</span>
                        <span className="text-body-sm text-muted-foreground">
                          Gross {formatWon(payslip.totalPay)} · deductions{' '}
                          {formatWon(
                            payslip.lines
                              .filter((line) => line.kind === 'deduction')
                              .reduce((sum, line) => sum + line.amount, 0),
                          )}
                          {payslip.lines.some((line) => line.kind === 'bonus')
                            ? ' · with bonus'
                            : ''}
                        </span>
                      </div>
                      <span className="tabular-nums">{formatWon(payslip.netPay)}</span>
                      <div className="flex gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => edit(payslip)}
                          aria-label={`Edit the ${payslip.payMonth} payslip`}
                        >
                          Edit
                        </Button>
                        <ConfirmDialog
                          title={`Delete the ${payslip.payMonth} payslip?`}
                          description="The salary entry it added to the ledger is deleted too."
                          onConfirm={() => remove(payslip)}
                          returnFocusRef={sectionTitle}
                          trigger={
                            <Button
                              type="button"
                              variant="outline"
                              aria-label={`Delete the ${payslip.payMonth} payslip`}
                            >
                              Delete
                            </Button>
                          }
                        />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
          <form onSubmit={(event) => void save(event)} className="flex flex-col gap-4">
            <h3 className="text-body font-medium">
              {form.id === null ? 'New payslip' : `Edit the ${form.payMonth} payslip`}
            </h3>
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="flex flex-col gap-2">
                <Label htmlFor="payslip-month">Pay month</Label>
                <Input
                  id="payslip-month"
                  type="month"
                  value={form.payMonth}
                  onChange={(event) => set({ payMonth: event.target.value })}
                />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="payslip-date">Pay date (optional)</Label>
                <Input
                  id="payslip-date"
                  type="date"
                  value={form.payDate}
                  onChange={(event) => set({ payDate: event.target.value })}
                />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="payslip-gross">Gross pay</Label>
                <Input
                  id="payslip-gross"
                  inputMode="numeric"
                  autoComplete="off"
                  value={form.gross}
                  onChange={(event) => set({ gross: event.target.value })}
                />
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              {standard.map(([code, label]) => (
                <div key={code} className="flex flex-col gap-2">
                  <Label htmlFor={`payslip-${code}`}>{label}</Label>
                  <Input
                    id={`payslip-${code}`}
                    inputMode="numeric"
                    autoComplete="off"
                    value={form.amounts[code] ?? ''}
                    onChange={(event) =>
                      set({ amounts: { ...form.amounts, [code]: event.target.value } })
                    }
                  />
                </div>
              ))}
            </div>
            <div className="grid gap-4 sm:grid-cols-4">
              <div className="flex flex-col gap-2">
                <Label htmlFor="payslip-other-name">Other deduction name</Label>
                <Input
                  id="payslip-other-name"
                  maxLength={30}
                  value={form.otherName}
                  onChange={(event) => set({ otherName: event.target.value })}
                />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="payslip-other-amount">Other deduction</Label>
                <Input
                  id="payslip-other-amount"
                  inputMode="numeric"
                  autoComplete="off"
                  value={form.otherAmount}
                  onChange={(event) => set({ otherAmount: event.target.value })}
                />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="payslip-bonus-name">Bonus name</Label>
                <Input
                  id="payslip-bonus-name"
                  maxLength={30}
                  value={form.bonusName}
                  onChange={(event) => set({ bonusName: event.target.value })}
                />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="payslip-bonus-amount">Bonus</Label>
                <Input
                  id="payslip-bonus-amount"
                  inputMode="numeric"
                  autoComplete="off"
                  value={form.bonusAmount}
                  onChange={(event) => set({ bonusAmount: event.target.value })}
                />
              </div>
            </div>
            <p className="tabular-nums" aria-live="polite">
              Net pay: {net === null ? '—' : formatWon(net)}
            </p>
            <div className="flex flex-wrap gap-3">
              <Button type="submit" aria-busy={busy || undefined}>
                {busy ? 'Saving…' : form.id === null ? 'Save payslip' : 'Save changes'}
              </Button>
              {form.id !== null ? (
                <Button type="button" variant="outline" onClick={reset}>
                  Cancel
                </Button>
              ) : null}
            </div>
          </form>
        </CardContent>
      </Card>
    </section>
  );
}
