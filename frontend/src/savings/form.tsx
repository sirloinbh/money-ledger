import { type FormEvent, useEffect, useState } from 'react';

import { MAX_WON_TEXT } from '../../../shared/contract';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { NativeSelect } from '../components/ui/native-select';
import { serviceToday } from '../lib/format';
import {
  Account,
  interestLabels,
  InterestType,
  parseWon,
  ratePattern,
  SaveBody,
  SavingsDraft,
} from './model';

export function SavingsForm({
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
  // The form took the place of the button that opened it.
  useEffect(() => {
    document.getElementById(`${prefix}-name`)?.focus();
  }, [prefix]);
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
    if (saving) return;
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
        <Button type="submit" aria-disabled={saving || undefined}>
          {account ? 'Save' : 'Add'}
        </Button>
        <Button
          type="button"
          variant="ghost"
          aria-disabled={saving || undefined}
          onClick={() => {
            if (!saving) onCancel();
          }}
        >
          Cancel
        </Button>
      </div>
    </form>
  );
}
