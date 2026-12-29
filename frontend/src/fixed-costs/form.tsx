import { type FormEvent, useState } from 'react';

import { MAX_WON_TEXT } from '../../../shared/contract';
import { categoryLabel } from '../category-label';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { NativeSelect } from '../components/ui/native-select';
import { serviceToday } from '../lib/format';
import { Category, Draft, FixedCost, parseWon, presets, SaveBody } from './model';

export function FixedCostForm({
  item,
  categories,
  saving,
  onCancel,
  onSave,
  onInvalid,
}: {
  item?: FixedCost;
  categories: Category[];
  saving: boolean;
  onCancel: () => void;
  onSave: (body: SaveBody) => Promise<void>;
  onInvalid: (message: string) => void;
}) {
  const [draft, setDraft] = useState<Draft>(() => ({
    name: item?.name ?? '',
    categoryId: item ? String(item.categoryId) : '',
    amount: item ? String(item.amount) : '',
    variable: item?.variable ?? false,
    dayOfMonth: item ? String(item.dayOfMonth) : '',
    // #588 Always the current month: every month since the start gets an entry, so the month shown must not leak in.
    startMonth: item?.startMonth ?? serviceToday().slice(0, 7),
  }));
  const [invalid, setInvalid] = useState<keyof Draft | undefined>(undefined);
  // The preset whose default category is not there (renamed or hidden).
  const [unmatched, setUnmatched] = useState<string | undefined>(undefined);
  const prefix = item ? `fixed-cost-${item.id}` : 'fixed-cost-new';
  const change = (next: Partial<Draft>) => {
    setInvalid(undefined);
    setDraft((current) => ({ ...current, ...next }));
  };
  // Hidden categories are offered only when the item already uses one.
  const choices = categories.filter(
    (category) => !category.hidden || String(category.id) === draft.categoryId,
  );

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const refuse = (field: keyof Draft, message: string) => {
      setInvalid(field);
      onInvalid(message);
      document.getElementById(`${prefix}-${field}`)?.focus();
    };
    const name = draft.name.trim();
    if (!name) return refuse('name', 'Enter a name');
    if (!draft.categoryId) return refuse('categoryId', 'Choose an expense category');
    const amount = parseWon(draft.amount);
    if (amount === undefined)
      return refuse('amount', `Enter the amount as a whole number of won, up to ${MAX_WON_TEXT}`);
    const day = Number(draft.dayOfMonth);
    if (!/^\d{1,2}$/.test(draft.dayOfMonth) || day < 1 || day > 31) {
      return refuse('dayOfMonth', 'Enter a day between 1 and 31');
    }
    if (!item && !/^\d{4}-(0[1-9]|1[0-2])$/.test(draft.startMonth)) {
      return refuse('startMonth', 'Enter the start month as YYYY-MM');
    }
    await onSave({
      name,
      categoryId: Number(draft.categoryId),
      amount,
      variable: draft.variable,
      dayOfMonth: day,
      ...(item ? {} : { startMonth: draft.startMonth }),
    });
  };

  const described = (field: keyof Draft) => (invalid === field ? 'fixed-costs-notice' : undefined);

  return (
    <form
      aria-label={item ? `Edit ${item.name}` : 'New fixed cost'}
      className="flex flex-col gap-3"
      onSubmit={(event) => void submit(event)}
    >
      {item ? null : (
        <div className="flex flex-col gap-2">
          <p className="text-body-sm text-muted-foreground">Start from a common one</p>
          <div className="flex flex-wrap gap-2">
            {presets.map((preset) => (
              <Button
                key={preset.name}
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  const category = categories.find(
                    (choice) => choice.name === preset.category && !choice.hidden,
                  );
                  // No match: clear the category, so an earlier choice is not kept without the user noticing.
                  setUnmatched(category ? undefined : preset.category);
                  change({
                    name: preset.name,
                    variable: preset.variable,
                    categoryId: category ? String(category.id) : '',
                  });
                }}
              >
                {preset.name}
              </Button>
            ))}
          </div>
          {unmatched ? (
            <p id={`${prefix}-preset-hint`} className="text-caption text-muted-foreground">
              There is no category named {unmatched}. Choose a category below.
            </p>
          ) : null}
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-2">
          <Label htmlFor={`${prefix}-name`}>Name</Label>
          <Input
            id={`${prefix}-name`}
            value={draft.name}
            maxLength={30}
            aria-invalid={invalid === 'name' || undefined}
            aria-describedby={described('name')}
            onChange={(event) => change({ name: event.target.value })}
          />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor={`${prefix}-categoryId`}>Category</Label>
          <NativeSelect
            id={`${prefix}-categoryId`}
            value={draft.categoryId}
            aria-invalid={invalid === 'categoryId' || undefined}
            aria-describedby={
              [unmatched ? `${prefix}-preset-hint` : '', described('categoryId') ?? '']
                .join(' ')
                .trim() || undefined
            }
            onChange={(event) => {
              setUnmatched(undefined);
              change({ categoryId: event.target.value });
            }}
          >
            <option value="">Choose</option>
            {choices.map((category) => (
              <option key={category.id} value={category.id}>
                {category.hidden
                  ? `${categoryLabel(category.name)} (hidden)`
                  : categoryLabel(category.name)}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor={`${prefix}-amount`}>
            {draft.variable ? 'First estimate (KRW)' : 'Amount (KRW)'}
          </Label>
          <Input
            id={`${prefix}-amount`}
            inputMode="numeric"
            autoComplete="off"
            value={draft.amount}
            aria-invalid={invalid === 'amount' || undefined}
            aria-describedby={described('amount')}
            onChange={(event) => change({ amount: event.target.value })}
          />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor={`${prefix}-dayOfMonth`}>Day of the month</Label>
          <Input
            id={`${prefix}-dayOfMonth`}
            inputMode="numeric"
            autoComplete="off"
            value={draft.dayOfMonth}
            aria-invalid={invalid === 'dayOfMonth' || undefined}
            aria-describedby={described('dayOfMonth')}
            onChange={(event) => change({ dayOfMonth: event.target.value })}
          />
        </div>
        {item ? null : (
          <div className="flex flex-col gap-2">
            <Label htmlFor={`${prefix}-startMonth`}>Start month</Label>
            <Input
              id={`${prefix}-startMonth`}
              autoComplete="off"
              value={draft.startMonth}
              aria-invalid={invalid === 'startMonth' || undefined}
              aria-describedby={described('startMonth')}
              onChange={(event) => change({ startMonth: event.target.value })}
            />
          </div>
        )}
      </div>
      <label className="flex items-center gap-2 text-body-sm">
        <input
          type="checkbox"
          className="size-4 accent-primary"
          checked={draft.variable}
          onChange={(event) => change({ variable: event.target.checked })}
        />
        The amount changes every month (confirm it each month)
      </label>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={saving}>
          {item ? 'Save' : 'Add'}
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
