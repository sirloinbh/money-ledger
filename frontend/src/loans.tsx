import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';

import { MAX_WON_TEXT } from '../../shared/contract';
import { assetsPath } from './asset-model';
import type { AssetsAnswer } from './assets';
import { Badge } from './components/ui/badge';
import { Button } from './components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './components/ui/card';
import { ConfirmDialog } from './components/ui/confirm-dialog';
import { Input } from './components/ui/input';
import { Label } from './components/ui/label';
import { Notice } from './components/ui/notice';
import { selectClass } from './entry-filters-state';
import { addDueOnce } from './fixed-costs-api';
import { formatWon, withoutThousands, wonFromDigits } from './format';
import { ledgerKeys, refreshLedger } from './ledger-query';
import { type RequestError, requestJson } from './lib/api';
import { serviceToday } from './lib/format';
import { type ApiRequest, useApiMutation, useApiQuery } from './lib/query';
import { useNotice } from './lib/use-notice';
import { portfolioKeys } from './portfolio-query';
import { refreshReads } from './query-reads';
import { monthLabel } from './trend-series';

// #389 Loans. A loan adds its interest as an expense entry on its payment day every month and lowers a debt asset by
// the principal part. The server adds the due months when the app opens (the same call as the fixed costs), and the
// amounts come from the server's numeric math. The user types the real amounts of the latest month when the bank
// differs; later months continue from that balance.

type Repayment = 'equal_payment' | 'equal_principal' | 'interest_only';
type PaidMonth = {
  month: string;
  interest: number;
  principalPaid: number;
  balanceAfter: number;
  adjusted: boolean;
};
type Installment = {
  month: string;
  date: string;
  interest: number;
  principal: number;
  balanceAfter: number;
};
type Loan = {
  id: number;
  name: string;
  principal: number;
  annualRate: string;
  repayment: Repayment;
  termMonths: number;
  paymentDay: number;
  startMonth: string;
  debtAssetId: number | null;
  debtAssetName: string | null;
  categoryHidden: boolean;
  balance: number;
  paidMonths: number;
  paid: PaidMonth[];
  schedule: Installment[];
};

const loansPath = '/api/ledger/loans';
const repaymentLabels: Record<Repayment, string> = {
  equal_payment: 'Equal payment',
  equal_principal: 'Equal principal',
  interest_only: 'Interest only',
};
const previewRows = 12;

const parseWon = (text: string) => wonFromDigits(withoutThousands(text));
const ratePattern = /^\d{1,3}(\.\d{1,4})?$/;

export function LoanManager() {
  const client = useQueryClient();
  const list = useQuery<{ loans: Loan[] }, RequestError>({
    queryKey: ledgerKeys.loans(),
    queryFn: async ({ signal }) => {
      await addDueOnce();
      return requestJson<{ loans: Loan[] }>(loansPath, { signal });
    },
  });
  const assets = useApiQuery<AssetsAnswer>(portfolioKeys.assets(), assetsPath);
  const debts = (assets.data?.assets ?? []).filter(
    (asset) => asset.type === 'debt' && asset.currency === 'KRW' && asset.valueKrw !== null,
  );
  // undefined: no form; 'new': the add form; a number: editing that loan.
  const [form, setForm] = useState<'new' | number | undefined>(undefined);
  const [correcting, setCorrecting] = useState<number | undefined>(undefined);
  const [saving, setSaving] = useState(false);
  const notice = useNotice();
  const { error: showError, status: showStatus, clear } = notice;
  const write = useApiMutation<unknown, ApiRequest>((request) => request);

  const run = async (request: ApiRequest, done: string) => {
    if (saving) return false;
    setSaving(true);
    try {
      try {
        await write.mutateAsync(request);
      } catch (cause) {
        showError(cause, 'Could not save the loan');
        return false;
      }
      showStatus(done);
      // The loan changes entries and the debt asset, so every ledger and portfolio read loads again.
      await refreshLedger(client);
      await refreshReads(client, portfolioKeys.assets());
      await refreshReads(client, portfolioKeys.netWorthAll());
      return true;
    } finally {
      setSaving(false);
    }
  };

  const loans = list.data?.loans;
  const failed = list.isError && !list.isFetching;
  return (
    <section aria-labelledby="loans-title" className="flex flex-col gap-4">
      <h2 id="loans-title">Loans</h2>
      <Notice id="loans-notice" notice={notice.notice} />
      {failed ? (
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-body-sm text-muted-foreground">Could not load the loans.</p>
          <Button type="button" variant="outline" size="sm" onClick={() => void list.refetch()}>
            Try again
          </Button>
        </div>
      ) : null}
      {loans === undefined ? (
        failed ? null : (
          <p className="text-body-sm text-muted-foreground">Loading loans</p>
        )
      ) : (
        <Card>
          <CardHeader>
            <CardTitle asHeading="h3">Loan schedule</CardTitle>
            <CardDescription>
              Interest is added as an expense on each payment day and the principal lowers the debt
              asset.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {loans.length === 0 ? (
              <p className="text-body-sm text-muted-foreground">There are no loans yet.</p>
            ) : (
              <ul aria-label="Loans" className="flex flex-col divide-y">
                {loans.map((loan) => (
                  <li key={loan.id} className="flex flex-col gap-3 py-3 first:pt-0 last:pb-0">
                    {form === loan.id ? (
                      <LoanForm
                        loan={loan}
                        debts={debts}
                        saving={saving}
                        onCancel={() => setForm(undefined)}
                        onInvalid={(message) => showError(message)}
                        onSave={async (body) => {
                          const saved = await run(
                            { path: `${loansPath}/${loan.id}`, method: 'PATCH', body },
                            `${loan.name} updated. It applies to months added from now on`,
                          );
                          if (saved) setForm(undefined);
                        }}
                      />
                    ) : (
                      <LoanRow
                        loan={loan}
                        disabled={saving}
                        correcting={correcting === loan.id}
                        onEdit={() => {
                          clear();
                          setCorrecting(undefined);
                          setForm(loan.id);
                        }}
                        onCorrectOpen={() => {
                          clear();
                          setForm(undefined);
                          setCorrecting(loan.id);
                        }}
                        onCorrectCancel={() => setCorrecting(undefined)}
                        onCorrect={async (month, interest, principal) => {
                          const saved = await run(
                            {
                              path: `${loansPath}/${loan.id}/months/${month}`,
                              method: 'PUT',
                              body: { interest, principal },
                            },
                            `${loan.name} ${monthLabel(month)} corrected`,
                          );
                          if (saved) setCorrecting(undefined);
                        }}
                        onDelete={() =>
                          run(
                            { path: `${loansPath}/${loan.id}`, method: 'DELETE' },
                            `${loan.name} removed`,
                          )
                        }
                        onInvalid={(message) => showError(message)}
                      />
                    )}
                  </li>
                ))}
              </ul>
            )}
            {form === 'new' ? (
              <LoanForm
                debts={debts}
                saving={saving}
                onCancel={() => setForm(undefined)}
                onInvalid={(message) => showError(message)}
                onSave={async (body) => {
                  const saved = await run({ path: loansPath, body }, `${body.name} added`);
                  if (saved) setForm(undefined);
                }}
              />
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    clear();
                    setCorrecting(undefined);
                    setForm('new');
                  }}
                >
                  Add loan
                </Button>
                {debts.length === 0 && assets.data !== undefined ? (
                  <p className="text-body-sm text-muted-foreground">
                    Add a debt asset in won on the Portfolio page first.
                  </p>
                ) : null}
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </section>
  );
}

function LoanRow({
  loan,
  disabled,
  correcting,
  onEdit,
  onCorrectOpen,
  onCorrectCancel,
  onCorrect,
  onDelete,
  onInvalid,
}: {
  loan: Loan;
  disabled: boolean;
  correcting: boolean;
  onEdit: () => void;
  onCorrectOpen: () => void;
  onCorrectCancel: () => void;
  onCorrect: (month: string, interest: number, principal: number) => Promise<void>;
  onDelete: () => Promise<boolean>;
  onInvalid: (message: string) => void;
}) {
  const [showAll, setShowAll] = useState(false);
  const [interest, setInterest] = useState('');
  const [principal, setPrincipal] = useState('');
  const latest = loan.paid.at(-1);
  const rows = showAll ? loan.schedule : loan.schedule.slice(0, previewRows);
  const next = loan.schedule[0];

  const correct = async (event: FormEvent) => {
    event.preventDefault();
    if (!latest) return;
    const interestWon = parseWon(interest);
    const principalWon = parseWon(principal);
    if (interestWon === undefined || principalWon === undefined) {
      onInvalid(
        `Enter the interest and the principal as whole numbers of won, up to ${MAX_WON_TEXT}`,
      );
      return;
    }
    await onCorrect(latest.month, interestWon, principalWon);
  };

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-1">
          <p className="flex flex-wrap items-center gap-2 text-body-sm font-medium break-words">
            {loan.name}
            <Badge variant="outline">{repaymentLabels[loan.repayment]}</Badge>
            {loan.debtAssetId === null ? <Badge variant="secondary">No debt asset</Badge> : null}
            {loan.categoryHidden ? <Badge variant="secondary">Category hidden</Badge> : null}
            {loan.schedule.length === 0 ? <Badge variant="secondary">Paid off</Badge> : null}
          </p>
          <p className="text-body-sm text-muted-foreground">
            <span className="tabular-nums">{loan.annualRate}%</span> a year · day {loan.paymentDay}
            {loan.paymentDay >= 29 ? ' (or the last day)' : ''} · {loan.paidMonths} of{' '}
            {loan.termMonths} months paid
          </p>
          <p className="text-body-sm">
            Owed <span className="tabular-nums">{formatWon(loan.balance)}</span>
            {loan.debtAssetName ? (
              <span className="text-muted-foreground"> · lowers {loan.debtAssetName}</span>
            ) : null}
          </p>
          {next ? (
            <p className="text-body-sm text-muted-foreground">
              Next {next.date}: interest{' '}
              <span className="tabular-nums">{formatWon(next.interest)}</span>, principal{' '}
              <span className="tabular-nums">{formatWon(next.principal)}</span>
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-2">
          {latest ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={disabled}
              aria-label={`Correct ${monthLabel(latest.month)} of ${loan.name}`}
              onClick={onCorrectOpen}
            >
              Correct {monthLabel(latest.month)}
            </Button>
          ) : null}
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={disabled}
            aria-label={`Edit ${loan.name}`}
            onClick={onEdit}
          >
            Edit
          </Button>
          <ConfirmDialog
            title={`Remove ${loan.name}?`}
            description="The schedule is removed. The entries it added and the debt asset stay as they are."
            confirmLabel="Remove"
            onConfirm={async () => {
              if (!(await onDelete())) throw new Error('Could not remove the loan');
            }}
            trigger={
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={disabled}
                aria-label={`Remove ${loan.name}`}
              >
                Remove
              </Button>
            }
          />
        </div>
      </div>
      {correcting && latest ? (
        <form
          aria-label={`Correct ${loan.name}`}
          className="flex flex-col gap-3"
          onSubmit={(event) => void correct(event)}
        >
          <p className="text-body-sm text-muted-foreground">
            What the bank charged for {monthLabel(latest.month)}. Later months continue from the new
            balance.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-2">
              <Label htmlFor={`loan-${loan.id}-interest`}>Interest (KRW)</Label>
              <Input
                id={`loan-${loan.id}-interest`}
                inputMode="numeric"
                autoComplete="off"
                value={interest}
                placeholder={String(latest.interest)}
                onChange={(event) => setInterest(event.target.value)}
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor={`loan-${loan.id}-principal`}>Principal paid (KRW)</Label>
              <Input
                id={`loan-${loan.id}-principal`}
                inputMode="numeric"
                autoComplete="off"
                value={principal}
                placeholder={String(latest.principalPaid)}
                onChange={(event) => setPrincipal(event.target.value)}
              />
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={disabled}>
              Save
            </Button>
            <Button type="button" variant="ghost" onClick={onCorrectCancel}>
              Cancel
            </Button>
          </div>
        </form>
      ) : null}
      {rows.length > 0 ? (
        <div className="overflow-x-auto">
          <table className="w-full text-body-sm">
            <caption className="sr-only">Remaining payments of {loan.name}</caption>
            <thead>
              <tr className="text-left text-muted-foreground">
                <th scope="col" className="py-1 pr-3 font-normal">
                  Month
                </th>
                <th scope="col" className="py-1 pr-3 text-right font-normal">
                  Interest
                </th>
                <th scope="col" className="py-1 pr-3 text-right font-normal">
                  Principal
                </th>
                <th scope="col" className="py-1 text-right font-normal">
                  Owed after
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.month}>
                  <th scope="row" className="py-1 pr-3 text-left font-normal">
                    {monthLabel(row.month)}
                  </th>
                  <td className="py-1 pr-3 text-right tabular-nums">{formatWon(row.interest)}</td>
                  <td className="py-1 pr-3 text-right tabular-nums">{formatWon(row.principal)}</td>
                  <td className="py-1 text-right tabular-nums">{formatWon(row.balanceAfter)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {loan.schedule.length > previewRows ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-expanded={showAll}
              onClick={() => setShowAll(!showAll)}
            >
              {showAll ? 'Show fewer months' : `Show all ${loan.schedule.length} months`}
            </Button>
          ) : null}
        </div>
      ) : null}
    </>
  );
}

type LoanDraft = {
  name: string;
  principal: string;
  annualRate: string;
  repayment: Repayment;
  termMonths: string;
  paymentDay: string;
  startMonth: string;
  debtAssetId: string;
};

type SaveBody = {
  name: string;
  annualRate: string;
  paymentDay: number;
  principal?: number;
  repayment?: Repayment;
  termMonths?: number;
  startMonth?: string;
  debtAssetId?: number;
};

function LoanForm({
  loan,
  debts,
  saving,
  onCancel,
  onSave,
  onInvalid,
}: {
  loan?: Loan;
  debts: { id: number; name: string }[];
  saving: boolean;
  onCancel: () => void;
  onSave: (body: SaveBody) => Promise<void>;
  onInvalid: (message: string) => void;
}) {
  const [draft, setDraft] = useState<LoanDraft>(() => ({
    name: loan?.name ?? '',
    principal: '',
    annualRate: loan?.annualRate ?? '',
    repayment: 'equal_payment',
    termMonths: '',
    paymentDay: loan ? String(loan.paymentDay) : '',
    startMonth: serviceToday().slice(0, 7),
    debtAssetId: '',
  }));
  const [invalid, setInvalid] = useState<keyof LoanDraft | undefined>(undefined);
  const prefix = loan ? `loan-${loan.id}` : 'loan-new';
  const change = (next: Partial<LoanDraft>) => {
    setInvalid(undefined);
    setDraft((current) => ({ ...current, ...next }));
  };
  const field = (key: keyof LoanDraft, value: string) => ({
    id: `${prefix}-${key}`,
    value,
    'aria-invalid': invalid === key || undefined,
    'aria-describedby': invalid === key ? 'loans-notice' : undefined,
    onChange: (event: { target: { value: string } }) => change({ [key]: event.target.value }),
  });

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const refuse = (key: keyof LoanDraft, message: string) => {
      setInvalid(key);
      onInvalid(message);
      document.getElementById(`${prefix}-${key}`)?.focus();
    };
    const name = draft.name.trim();
    if (!name) return refuse('name', 'Enter a name');
    const principal = parseWon(draft.principal);
    if (!loan && (principal === undefined || principal < 1)) {
      return refuse('principal', `Enter what is owed as whole won, up to ${MAX_WON_TEXT}`);
    }
    const rate = draft.annualRate.trim();
    if (!ratePattern.test(rate) || Number(rate) > 100) {
      return refuse(
        'annualRate',
        'Enter the yearly rate in percent, 100 or less, up to 4 decimals',
      );
    }
    const day = Number(draft.paymentDay);
    if (!/^\d{1,2}$/.test(draft.paymentDay) || day < 1 || day > 31) {
      return refuse('paymentDay', 'Enter a day between 1 and 31');
    }
    if (loan) {
      await onSave({ name, annualRate: rate, paymentDay: day });
      return;
    }
    const term = Number(draft.termMonths);
    if (!/^\d{1,3}$/.test(draft.termMonths) || term < 1 || term > 600) {
      return refuse('termMonths', 'Enter the months left, from 1 to 600');
    }
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(draft.startMonth)) {
      return refuse('startMonth', 'Enter the first payment month as YYYY-MM');
    }
    if (!draft.debtAssetId) return refuse('debtAssetId', 'Choose the debt asset');
    await onSave({
      name,
      annualRate: rate,
      paymentDay: day,
      principal,
      repayment: draft.repayment,
      termMonths: term,
      startMonth: draft.startMonth,
      debtAssetId: Number(draft.debtAssetId),
    });
  };

  return (
    <form
      aria-label={loan ? `Edit ${loan.name}` : 'New loan'}
      className="flex flex-col gap-3"
      onSubmit={(event) => void submit(event)}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-2">
          <Label htmlFor={`${prefix}-name`}>Name</Label>
          <Input {...field('name', draft.name)} maxLength={30} />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor={`${prefix}-annualRate`}>Yearly rate (%)</Label>
          <Input
            {...field('annualRate', draft.annualRate)}
            inputMode="decimal"
            autoComplete="off"
          />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor={`${prefix}-paymentDay`}>Payment day of the month</Label>
          <Input
            {...field('paymentDay', draft.paymentDay)}
            inputMode="numeric"
            autoComplete="off"
          />
        </div>
        {loan ? null : (
          <>
            <div className="flex flex-col gap-2">
              <Label htmlFor={`${prefix}-principal`}>Owed at the first payment (KRW)</Label>
              <Input
                {...field('principal', draft.principal)}
                inputMode="numeric"
                autoComplete="off"
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor={`${prefix}-repayment`}>Repayment</Label>
              <select
                {...field('repayment', draft.repayment)}
                className={selectClass}
                onChange={(event) => change({ repayment: event.target.value as Repayment })}
              >
                {(Object.keys(repaymentLabels) as Repayment[]).map((key) => (
                  <option key={key} value={key}>
                    {repaymentLabels[key]}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor={`${prefix}-termMonths`}>Months left</Label>
              <Input
                {...field('termMonths', draft.termMonths)}
                inputMode="numeric"
                autoComplete="off"
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor={`${prefix}-startMonth`}>First payment month</Label>
              <Input {...field('startMonth', draft.startMonth)} autoComplete="off" />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor={`${prefix}-debtAssetId`}>Debt asset it lowers</Label>
              <select {...field('debtAssetId', draft.debtAssetId)} className={selectClass}>
                <option value="">Choose</option>
                {debts.map((asset) => (
                  <option key={asset.id} value={asset.id}>
                    {asset.name}
                  </option>
                ))}
              </select>
            </div>
          </>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={saving}>
          {loan ? 'Save' : 'Add'}
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
