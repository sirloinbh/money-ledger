import { type FormEvent, useEffect, useState } from 'react';

import { MAX_WON_TEXT } from '../../../shared/contract';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { NativeSelect } from '../components/ui/native-select';
import { serviceToday } from '../lib/format';
import {
  Loan,
  LoanDraft,
  parseWon,
  ratePattern,
  Repayment,
  repaymentLabels,
  SaveBody,
} from './model';

export function LoanForm({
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
  // The form took the place of the button that opened it.
  useEffect(() => {
    document.getElementById(`${prefix}-name`)?.focus();
  }, [prefix]);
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
    if (saving) return;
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
              <NativeSelect
                {...field('repayment', draft.repayment)}
                onChange={(event) => change({ repayment: event.target.value as Repayment })}
              >
                {(Object.keys(repaymentLabels) as Repayment[]).map((key) => (
                  <option key={key} value={key}>
                    {repaymentLabels[key]}
                  </option>
                ))}
              </NativeSelect>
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
              <NativeSelect {...field('debtAssetId', draft.debtAssetId)}>
                <option value="">Choose</option>
                {debts.map((asset) => (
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
          {loan ? 'Save' : 'Add'}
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
