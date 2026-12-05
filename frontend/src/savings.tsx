import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { Link } from 'react-router';

import { MAX_WON_TEXT, RATE_PATTERN } from '../../shared/contract';
import { assetsPath } from './asset-model';
import type { AssetsAnswer } from './assets';
import { Badge } from './components/ui/badge';
import { Button } from './components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './components/ui/card';
import { ConfirmDialog } from './components/ui/confirm-dialog';
import { Input } from './components/ui/input';
import { Label } from './components/ui/label';
import { NativeSelect } from './components/ui/native-select';
import { Notice } from './components/ui/notice';
import { addDueOnce } from './fixed-costs-api';
import { formatWon, withoutThousands, wonFromDigits } from './format';
import { ledgerKeys, refreshLedger } from './ledger-query';
import { type RequestError, requestJson } from './lib/api';
import { useCreateKey } from './lib/create-key';
import { serviceToday } from './lib/format';
import { type ApiRequest, useApiMutation, useApiQuery } from './lib/query';
import { useNotice } from './lib/use-notice';
import { portfolioKeys } from './portfolio-query';
import { refreshReads } from './query-reads';

// #390 Installment savings. Each month an account adds one deposit on its day as a transfer entry (not spending) and
// raises its cash asset. A month after the last deposit it pays the interest once, as interest income, and is
// finished. The server adds what is due when the app opens (the same call as the fixed costs) and works out the
// interest; this section registers the accounts and shows where each one stands.

type InterestType = 'simple' | 'compound';
type Account = {
  id: number;
  name: string;
  monthlyAmount: number;
  depositDay: number;
  startMonth: string;
  termMonths: number;
  annualRate: string;
  interestType: InterestType;
  assetId: number | null;
  assetName: string | null;
  depositsMade: number;
  deposited: number;
  expectedInterest: number;
  maturityDate: string;
  nextDeposit: string | null;
  finished: boolean;
  interestPaid: number | null;
  goals: { id: number; name: string }[];
};

const savingsPath = '/api/ledger/savings';
const interestLabels: Record<InterestType, string> = { simple: 'Simple', compound: 'Compound' };

const parseWon = (text: string) => wonFromDigits(withoutThousands(text));
const ratePattern = RATE_PATTERN;

export function SavingsManager() {
  const client = useQueryClient();
  const list = useQuery<{ savings: Account[] }, RequestError>({
    queryKey: ledgerKeys.savings(),
    queryFn: async ({ signal }) => {
      await addDueOnce();
      return requestJson<{ savings: Account[] }>(savingsPath, { signal });
    },
  });
  const assets = useApiQuery<AssetsAnswer>(portfolioKeys.assets(), assetsPath);
  const cash = (assets.data?.assets ?? []).filter(
    (asset) => asset.type === 'cash' && asset.currency === 'KRW' && asset.valueKrw !== null,
  );
  // undefined: no form; 'new': the add form; a number: editing that account.
  const [form, setForm] = useState<'new' | number | undefined>(undefined);
  const [saving, setSaving] = useState(false);
  const notice = useNotice();
  const { error: showError, status: showStatus, clear } = notice;
  const key = useCreateKey();
  const write = useApiMutation<unknown, ApiRequest>(key.keyed, { onSuccess: key.done });

  const run = async (request: ApiRequest, done: string) => {
    if (saving) return false;
    setSaving(true);
    try {
      try {
        await write.mutateAsync(request);
      } catch (cause) {
        showError(cause, 'Could not save the savings account');
        return false;
      }
      showStatus(done);
      // Deposits change entries and the cash asset, so every ledger and portfolio read loads again.
      await refreshLedger(client);
      await refreshReads(client, portfolioKeys.assets());
      await refreshReads(client, portfolioKeys.netWorthAll());
      return true;
    } finally {
      setSaving(false);
    }
  };

  const accounts = list.data?.savings;
  const failed = list.isError && !list.isFetching;
  return (
    <section aria-labelledby="savings-title" className="flex flex-col gap-4">
      <h2 id="savings-title">Installment savings</h2>
      <Notice id="savings-notice" notice={notice.notice} />
      {failed ? (
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-body-sm text-muted-foreground">Could not load the savings accounts.</p>
          <Button type="button" variant="outline" size="sm" onClick={() => void list.refetch()}>
            Try again
          </Button>
        </div>
      ) : null}
      {accounts === undefined ? (
        failed ? null : (
          <p className="text-body-sm text-muted-foreground">Loading savings</p>
        )
      ) : (
        <Card>
          <CardHeader>
            <CardTitle asHeading="h3">Monthly deposits</CardTitle>
            <CardDescription>
              Each deposit is a transfer, not spending, and raises its cash asset. The interest is
              paid once at maturity.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {accounts.length === 0 ? (
              <p className="text-body-sm text-muted-foreground">
                There are no savings accounts yet.
              </p>
            ) : (
              <ul aria-label="Installment savings" className="flex flex-col divide-y">
                {accounts.map((account) => (
                  <li key={account.id} className="flex flex-col gap-3 py-3 first:pt-0 last:pb-0">
                    {form === account.id ? (
                      <SavingsForm
                        account={account}
                        cash={cash}
                        saving={saving}
                        onCancel={() => setForm(undefined)}
                        onInvalid={(message) => showError(message)}
                        onSave={async (body) => {
                          const saved = await run(
                            {
                              path: `${savingsPath}/${account.id}`,
                              method: 'PATCH',
                              body: { name: body.name, depositDay: body.depositDay },
                            },
                            `${account.name} updated. The day applies to deposits added from now on`,
                          );
                          if (saved) setForm(undefined);
                        }}
                      />
                    ) : (
                      <SavingsRow
                        account={account}
                        disabled={saving}
                        onEdit={() => {
                          clear();
                          setForm(account.id);
                        }}
                        onDelete={() =>
                          run(
                            { path: `${savingsPath}/${account.id}`, method: 'DELETE' },
                            `${account.name} removed`,
                          )
                        }
                      />
                    )}
                  </li>
                ))}
              </ul>
            )}
            {form === 'new' ? (
              <SavingsForm
                cash={cash}
                saving={saving}
                onCancel={() => setForm(undefined)}
                onInvalid={(message) => showError(message)}
                onSave={async (body) => {
                  const saved = await run({ path: savingsPath, body }, `${body.name} added`);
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
                    setForm('new');
                  }}
                >
                  Add savings account
                </Button>
                {cash.length === 0 && assets.data !== undefined ? (
                  <p className="text-body-sm text-muted-foreground">
                    Add a cash asset in won on the Portfolio page first.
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

function SavingsRow({
  account,
  disabled,
  onEdit,
  onDelete,
}: {
  account: Account;
  disabled: boolean;
  onEdit: () => void;
  onDelete: () => Promise<boolean>;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div className="flex min-w-0 flex-col gap-1">
        <p className="flex flex-wrap items-center gap-2 text-body-sm font-medium break-words">
          {account.name}
          <Badge variant="outline">{interestLabels[account.interestType]} interest</Badge>
          {account.finished ? <Badge variant="secondary">Matured</Badge> : null}
          {account.assetId === null ? <Badge variant="secondary">No cash asset</Badge> : null}
        </p>
        <p className="text-body-sm text-muted-foreground">
          <span className="tabular-nums">{formatWon(account.monthlyAmount)}</span> a month on day{' '}
          {account.depositDay}
          {account.depositDay >= 29 ? ' (or the last day)' : ''} ·{' '}
          <span className="tabular-nums">{account.annualRate}%</span> a year
        </p>
        <p className="text-body-sm">
          Deposited <span className="tabular-nums">{formatWon(account.deposited)}</span> (
          {account.depositsMade} of {account.termMonths} months)
          {account.assetName ? (
            <span className="text-muted-foreground"> · fills {account.assetName}</span>
          ) : null}
        </p>
        <p className="text-body-sm text-muted-foreground">
          {account.nextDeposit ? `Next deposit ${account.nextDeposit} · ` : ''}
          Matures {account.maturityDate} ·{' '}
          {account.finished && account.interestPaid !== null
            ? `interest paid ${formatWon(account.interestPaid)}`
            : `expected interest ${formatWon(account.expectedInterest)}`}
        </p>
        {account.goals.length > 0 ? (
          <p className="text-body-sm text-muted-foreground">
            Used by{' '}
            {account.goals.map((goal, index) => (
              <span key={goal.id}>
                {index > 0 ? ', ' : ''}
                <Link to="/goals" className="underline">
                  {goal.name}
                </Link>
              </span>
            ))}
          </p>
        ) : null}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={disabled}
          aria-label={`Edit ${account.name}`}
          onClick={onEdit}
        >
          Edit
        </Button>
        <ConfirmDialog
          title={`Remove ${account.name}?`}
          description="The schedule is removed. The deposit entries, the interest income and the cash asset stay as they are."
          confirmLabel="Remove"
          onConfirm={async () => {
            if (!(await onDelete())) throw new Error('Could not remove the savings account');
          }}
          trigger={
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={disabled}
              aria-label={`Remove ${account.name}`}
            >
              Remove
            </Button>
          }
        />
      </div>
    </div>
  );
}

type SaveBody = {
  name: string;
  depositDay: number;
  monthlyAmount?: number;
  startMonth?: string;
  termMonths?: number;
  annualRate?: string;
  interestType?: InterestType;
  assetId?: number;
};

type SavingsDraft = {
  name: string;
  monthlyAmount: string;
  depositDay: string;
  startMonth: string;
  termMonths: string;
  annualRate: string;
  interestType: InterestType;
  assetId: string;
};

function SavingsForm({
  account,
  cash,
  saving,
  onCancel,
  onSave,
  onInvalid,
}: {
  account?: Account;
  cash: { id: number; name: string }[];
  saving: boolean;
  onCancel: () => void;
  onSave: (body: SaveBody) => Promise<void>;
  onInvalid: (message: string) => void;
}) {
  const [draft, setDraft] = useState<SavingsDraft>(() => ({
    name: account?.name ?? '',
    monthlyAmount: '',
    depositDay: account ? String(account.depositDay) : '',
    startMonth: serviceToday().slice(0, 7),
    termMonths: '',
    annualRate: '',
    interestType: 'simple',
    assetId: '',
  }));
  const [invalid, setInvalid] = useState<keyof SavingsDraft | undefined>(undefined);
  const prefix = account ? `savings-${account.id}` : 'savings-new';
  const change = (next: Partial<SavingsDraft>) => {
    setInvalid(undefined);
    setDraft((current) => ({ ...current, ...next }));
  };
  const field = (key: keyof SavingsDraft) => ({
    id: `${prefix}-${key}`,
    'aria-invalid': invalid === key || undefined,
    'aria-describedby': invalid === key ? 'savings-notice' : undefined,
  });

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const refuse = (key: keyof SavingsDraft, message: string) => {
      setInvalid(key);
      onInvalid(message);
      document.getElementById(`${prefix}-${key}`)?.focus();
    };
    const name = draft.name.trim();
    if (!name) return refuse('name', 'Enter a name');
    const day = Number(draft.depositDay);
    if (!/^\d{1,2}$/.test(draft.depositDay) || day < 1 || day > 31) {
      return refuse('depositDay', 'Enter a day between 1 and 31');
    }
    if (account) {
      await onSave({ name, depositDay: day });
      return;
    }
    const monthly = parseWon(draft.monthlyAmount);
    if (monthly === undefined || monthly < 1) {
      return refuse(
        'monthlyAmount',
        `Enter the monthly deposit as whole won, up to ${MAX_WON_TEXT}`,
      );
    }
    const term = Number(draft.termMonths);
    if (!/^\d{1,3}$/.test(draft.termMonths) || term < 1 || term > 120) {
      return refuse('termMonths', 'Enter the months, from 1 to 120');
    }
    const rate = draft.annualRate.trim();
    if (!ratePattern.test(rate) || Number(rate) > 100) {
      return refuse(
        'annualRate',
        'Enter the yearly rate in percent, 100 or less, up to 4 decimals',
      );
    }
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(draft.startMonth)) {
      return refuse('startMonth', 'Enter the first deposit month as YYYY-MM');
    }
    if (!draft.assetId) return refuse('assetId', 'Choose the cash asset');
    await onSave({
      name,
      depositDay: day,
      monthlyAmount: monthly,
      startMonth: draft.startMonth,
      termMonths: term,
      annualRate: rate,
      interestType: draft.interestType,
      assetId: Number(draft.assetId),
    });
  };

  return (
    <form
      aria-label={account ? `Edit ${account.name}` : 'New savings account'}
      className="flex flex-col gap-3"
      onSubmit={(event) => void submit(event)}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-2">
          <Label htmlFor={`${prefix}-name`}>Name</Label>
          <Input
            {...field('name')}
            value={draft.name}
            maxLength={30}
            onChange={(event) => change({ name: event.target.value })}
          />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor={`${prefix}-depositDay`}>Deposit day of the month</Label>
          <Input
            {...field('depositDay')}
            value={draft.depositDay}
            inputMode="numeric"
            autoComplete="off"
            onChange={(event) => change({ depositDay: event.target.value })}
          />
        </div>
        {account ? null : (
          <>
            <div className="flex flex-col gap-2">
              <Label htmlFor={`${prefix}-monthlyAmount`}>Monthly deposit (KRW)</Label>
              <Input
                {...field('monthlyAmount')}
                value={draft.monthlyAmount}
                inputMode="numeric"
                autoComplete="off"
                onChange={(event) => change({ monthlyAmount: event.target.value })}
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor={`${prefix}-termMonths`}>Months of deposits</Label>
              <Input
                {...field('termMonths')}
                value={draft.termMonths}
                inputMode="numeric"
                autoComplete="off"
                onChange={(event) => change({ termMonths: event.target.value })}
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor={`${prefix}-annualRate`}>Yearly rate (%)</Label>
              <Input
                {...field('annualRate')}
                value={draft.annualRate}
                inputMode="decimal"
                autoComplete="off"
                onChange={(event) => change({ annualRate: event.target.value })}
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor={`${prefix}-interestType`}>Interest</Label>
              <NativeSelect
                {...field('interestType')}
                value={draft.interestType}
                onChange={(event) => change({ interestType: event.target.value as InterestType })}
              >
                {(Object.keys(interestLabels) as InterestType[]).map((key) => (
                  <option key={key} value={key}>
                    {interestLabels[key]}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor={`${prefix}-startMonth`}>First deposit month</Label>
              <Input
                {...field('startMonth')}
                value={draft.startMonth}
                autoComplete="off"
                onChange={(event) => change({ startMonth: event.target.value })}
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor={`${prefix}-assetId`}>Cash asset it fills</Label>
              <NativeSelect
                {...field('assetId')}
                value={draft.assetId}
                onChange={(event) => change({ assetId: event.target.value })}
              >
                <option value="">Choose</option>
                {cash.map((asset) => (
                  <option key={asset.id} value={asset.id}>
                    {asset.name}
                  </option>
                ))}
              </NativeSelect>
            </div>
          </>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={saving}>
          {account ? 'Save' : 'Add'}
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
