import { type FormEvent, type ReactNode, type RefObject, useEffect, useRef } from 'react';

import { categoryLabel } from './category-label';
import { Disclosure } from './components/disclosure/disclosure';
import { ResponsiveModal } from './components/responsive-modal/responsive-modal';
import { ToggleChips } from './components/toggle-chips/toggle-chips';
import { Button } from './components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from './components/ui/card';
import { Combobox } from './components/ui/combobox';
import { Input } from './components/ui/input';
import { Label } from './components/ui/label';
import { NativeSelect } from './components/ui/native-select';
import { kindLabel } from './entry-filters-state';
import {
  type Category,
  dayBefore,
  type Draft,
  type DraftPart,
  type Entry,
  maskAmount,
  parseAmount,
  type PaymentMethod,
  paymentMethodLabel,
  unmaskAmount,
} from './entry-model';
import { formatWon } from './format';
import { serviceToday } from './lib/format';

// #190 The new and edit entry form. The draft, the wrong field, and saving stay with EntryManager.
// #454 On the ledger and the day log it opens in a bottom sheet (`presentation="sheet"`): the amount is masked with
// thousands separators, quick date chips sit above the date, recent categories come first, and Save and Cancel are
// pinned at the bottom of the sheet. The share page keeps the form inline (`presentation="page"`).

export type EntryField = 'amount' | 'category';

const categoryText = (category: Category) =>
  category.hidden ? `${categoryLabel(category.name)} (hidden)` : categoryLabel(category.name);

/** #292 The parts of a split payment: a category and an amount each, with what is left to assign. */
function SplitEditor({
  draft,
  choices,
  onChange,
}: {
  draft: Draft;
  choices: Category[];
  onChange: (patch: Partial<Draft>) => void;
}) {
  const total = parseAmount(draft.amount);
  const sum = draft.splits.reduce((acc, part) => acc + (parseAmount(part.amount) ?? 0), 0);
  const left = total === undefined ? undefined : total - sum;
  const set = (index: number, patch: Partial<DraftPart>) =>
    onChange({
      splits: draft.splits.map((part, at) => (at === index ? { ...part, ...patch } : part)),
    });
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="mb-2 text-body-sm font-medium">Split into parts</legend>
      {draft.splits.map((part, index) => (
        <div
          key={index}
          className="grid grid-cols-[1fr_auto] items-end gap-2 sm:grid-cols-[1fr_10rem_auto]"
        >
          <div className="col-span-2 flex flex-col gap-1 sm:col-span-1">
            <Label htmlFor={`entry-part-category-${index}`}>Part {index + 1} category</Label>
            <NativeSelect
              id={`entry-part-category-${index}`}
              value={part.categoryId}
              onChange={(event) => set(index, { categoryId: event.target.value })}
            >
              <option value="">Choose a category</option>
              {choices.map((category) => (
                <option key={category.id} value={category.id}>
                  {categoryText(category)}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor={`entry-part-amount-${index}`}>Part {index + 1} amount</Label>
            <Input
              id={`entry-part-amount-${index}`}
              inputMode="numeric"
              autoComplete="off"
              value={part.amount}
              onChange={(event) => set(index, { amount: event.target.value })}
            />
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={draft.splits.length <= 2}
            aria-label={`Remove part ${index + 1}`}
            onClick={() => onChange({ splits: draft.splits.filter((_, at) => at !== index) })}
          >
            Remove
          </Button>
        </div>
      ))}
      <p aria-live="polite" className="text-body-sm text-muted-foreground">
        {left === undefined
          ? 'Enter the payment amount first.'
          : left === 0
            ? 'The parts add up to the payment.'
            : left > 0
              ? `${formatWon(left)} is left to assign.`
              : `The parts are ${formatWon(-left)} over the payment.`}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={draft.splits.length >= 10}
          onClick={() => onChange({ splits: [...draft.splits, { categoryId: '', amount: '' }] })}
        >
          Add a part
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() =>
            onChange({
              splits: [],
              categoryId: draft.splits.find((part) => part.categoryId)?.categoryId ?? '',
            })
          }
        >
          Undo the split
        </Button>
      </div>
    </fieldset>
  );
}

export function EntryForm({
  presentation = 'page',
  draft,
  editing,
  invalid,
  busy,
  choices,
  recent = [],
  stale,
  categoryId,
  merchants,
  dateRef,
  notice,
  onChange,
  onClearInvalid,
  onSubmit,
  onCancel,
  onClose,
}: {
  /** `sheet` is the modal bottom sheet (open while this is rendered); `page` is the inline card. */
  presentation?: 'page' | 'sheet';
  draft: Draft;
  editing: Entry | undefined;
  invalid: EntryField | undefined;
  busy: boolean;
  /** The categories offered for the draft's kind (see categoryChoice). */
  choices: Category[];
  /** Categories of the latest entries, offered first (#454). */
  recent?: Category[];
  /** The chosen category is no longer offered and must be chosen again. */
  stale: boolean;
  categoryId: string;
  /** Merchants of the entries already listed, offered as suggestions (#361). */
  merchants: readonly string[];
  dateRef: RefObject<HTMLInputElement | null>;
  /** Shown above the buttons of the sheet, where the notice of the page is covered (sheet only). */
  notice?: ReactNode;
  onChange: (patch: Partial<Draft>) => void;
  onClearInvalid: (field: EntryField) => void;
  onSubmit: (event: FormEvent) => void;
  onCancel: () => void;
  /** The sheet was closed with Escape, an outside press or its close button (#583). Left out: the same as Cancel. */
  onClose?: () => void;
}) {
  const sheet = presentation === 'sheet';
  const noticeId = sheet ? 'entry-sheet-notice' : 'entries-notice';
  const formId = 'entry-form';
  const title = editing ? 'Edit entry' : 'New entry';
  const amountRef = useRef<HTMLInputElement>(null);
  // A new sheet starts on the amount (the keyboard is the next thing needed); an edit starts on the date.
  const isEditing = editing !== undefined;
  useEffect(() => {
    if (!sheet) return;
    const timer = setTimeout(() => (isEditing ? dateRef : amountRef).current?.focus(), 0);
    return () => clearTimeout(timer);
  }, [sheet, isEditing, dateRef]);

  const today = serviceToday();
  const yesterday = dayBefore(today);
  const dateChip = draft.date === today ? 'today' : draft.date === yesterday ? 'yesterday' : 'pick';
  const amount = parseAmount(draft.amount);

  const form = (
    <form
      id={formId}
      aria-label={title}
      onSubmit={onSubmit}
      className={sheet ? 'grid gap-4 sm:grid-cols-2' : 'grid gap-4 md:grid-cols-2'}
    >
      <fieldset className="flex flex-col gap-2 sm:col-span-2">
        <legend className="mb-2 text-body-sm font-medium">Kind</legend>
        <div className="flex gap-4">
          {(['expense', 'income'] as const).map((kind) => (
            <label key={kind} className="flex items-center gap-2 text-body-sm">
              <input
                type="radio"
                name="entry-kind"
                value={kind}
                checked={draft.kind === kind}
                onChange={() => onChange({ kind, categoryId: '' })}
                className="size-4 accent-primary"
              />
              {kindLabel[kind]}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="flex flex-col gap-2">
        <Label htmlFor="entry-date">Date</Label>
        <ToggleChips
          aria-label="Quick dates"
          value={dateChip}
          options={[
            { value: 'today', label: 'Today' },
            { value: 'yesterday', label: 'Yesterday' },
            { value: 'pick', label: 'Pick a date' },
          ]}
          onValueChange={(value) => {
            if (value === 'today') onChange({ date: today });
            else if (value === 'yesterday') onChange({ date: yesterday });
            else if (value === 'pick') {
              const input = dateRef.current;
              input?.focus();
              try {
                input?.showPicker();
              } catch {
                // Not every browser opens the picker from a script; the focused field is enough.
              }
            }
          }}
        />
        <Input
          id="entry-date"
          ref={dateRef}
          type="date"
          required
          value={draft.date}
          onChange={(event) => onChange({ date: event.target.value })}
        />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="entry-amount">Amount (KRW)</Label>
        <Input
          id="entry-amount"
          ref={amountRef}
          inputMode="numeric"
          autoComplete="off"
          value={maskAmount(draft.amount)}
          aria-invalid={invalid === 'amount' || undefined}
          aria-describedby={invalid === 'amount' ? noticeId : undefined}
          onChange={(event) => {
            onClearInvalid('amount');
            onChange({ amount: unmaskAmount(event.target.value) });
          }}
        />
        {draft.amount.trim() !== '' && amount !== undefined ? (
          <p className="text-body-sm text-muted-foreground">{formatWon(amount)}</p>
        ) : null}
      </div>
      {draft.splits.length === 0 ? (
        <div className="flex flex-col gap-2">
          <Label htmlFor="entry-category">Category</Label>
          <NativeSelect
            id="entry-category"
            value={stale ? 'stale' : categoryId}
            aria-invalid={(invalid === 'category' && stale) || undefined}
            aria-describedby={invalid === 'category' ? noticeId : undefined}
            onChange={(event) => {
              onClearInvalid('category');
              onChange({ categoryId: event.target.value });
            }}
          >
            {stale ? (
              <option value="stale" disabled>
                Choose again
              </option>
            ) : null}
            <option value="">Uncategorized</option>
            {recent.length > 0 ? (
              <>
                <optgroup label="Recent">
                  {recent.map((category) => (
                    <option key={category.id} value={category.id}>
                      {categoryText(category)}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="All categories">
                  {choices.map((category) => (
                    <option key={category.id} value={category.id}>
                      {categoryText(category)}
                    </option>
                  ))}
                </optgroup>
              </>
            ) : (
              choices.map((category) => (
                <option key={category.id} value={category.id}>
                  {categoryText(category)}
                </option>
              ))
            )}
          </NativeSelect>
          {draft.kind === 'expense' ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="self-start"
              onClick={() =>
                onChange({
                  splits: [
                    { categoryId: stale ? '' : categoryId, amount: '' },
                    { categoryId: '', amount: '' },
                  ],
                })
              }
            >
              Split this payment
            </Button>
          ) : null}
        </div>
      ) : (
        <Disclosure
          open
          className="sm:col-span-2"
          summary={`Split into ${draft.splits.length} parts`}
        >
          <SplitEditor draft={draft} choices={choices} onChange={onChange} />
        </Disclosure>
      )}
      {draft.kind === 'expense' ? (
        <div className="flex flex-col gap-2">
          <Label htmlFor="entry-payment-method">Paid with</Label>
          <NativeSelect
            id="entry-payment-method"
            value={draft.paymentMethod}
            onChange={(event) =>
              onChange({ paymentMethod: event.target.value as PaymentMethod | '' })
            }
          >
            <option value="">Not set</option>
            {(Object.keys(paymentMethodLabel) as PaymentMethod[]).map((method) => (
              <option key={method} value={method}>
                {paymentMethodLabel[method]}
              </option>
            ))}
          </NativeSelect>
        </div>
      ) : null}
      <div className="flex flex-col gap-2">
        <Label htmlFor="entry-merchant">Merchant</Label>
        <Combobox
          id="entry-merchant"
          maxLength={50}
          autoComplete="off"
          value={draft.merchant}
          options={merchants}
          listLabel="Merchants used before"
          onValueChange={(merchant) => onChange({ merchant })}
        />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="entry-memo">Note</Label>
        <Input
          id="entry-memo"
          maxLength={200}
          value={draft.memo}
          onChange={(event) => onChange({ memo: event.target.value })}
        />
      </div>
      {sheet ? null : (
        <div className="flex gap-2 md:col-span-2">
          {/* Stays enabled while saving so focus is kept; the ref ignores a second press. */}
          <Button type="submit" aria-busy={busy || undefined}>
            {busy ? 'Saving…' : editing ? 'Save changes' : 'Add entry'}
          </Button>
          {editing ? (
            <Button type="button" variant="ghost" onClick={onCancel}>
              Cancel edit
            </Button>
          ) : null}
        </div>
      )}
    </form>
  );

  if (!sheet) {
    return (
      <Card>
        <CardHeader>
          <CardTitle asHeading="h3">{title}</CardTitle>
        </CardHeader>
        <CardContent>{form}</CardContent>
      </Card>
    );
  }
  return (
    <ResponsiveModal
      open
      title={title}
      onOpenChange={(open) => {
        if (!open) (onClose ?? onCancel)();
      }}
      // The footer is a direct child of the scrolling sheet, so it sticks to the bottom edge: Save stays in view.
      // It sticks inside the sheet's 24px padding, so -bottom-6 takes it to the edge itself (#608).
      className="[&>[data-slot=dialog-footer]]:sticky [&>[data-slot=dialog-footer]]:-bottom-6 [&>[data-slot=dialog-footer]]:z-10 [&>[data-slot=dialog-footer]]:-mx-6 [&>[data-slot=dialog-footer]]:-mb-6 [&>[data-slot=dialog-footer]]:border-t [&>[data-slot=dialog-footer]]:bg-background [&>[data-slot=dialog-footer]]:px-6 [&>[data-slot=dialog-footer]]:pt-3 [&>[data-slot=dialog-footer]]:pb-[max(0.75rem,env(safe-area-inset-bottom))]"
      footer={
        <div className="w-full">
          {/* #608 The answer to Save shows beside it: above the form it was scrolled out of view on a phone. */}
          {notice}
          <div className="flex gap-2 sm:justify-end">
            <Button
              type="button"
              variant="ghost"
              className="flex-1 sm:flex-none"
              onClick={onCancel}
            >
              Cancel
            </Button>
            {/* Stays enabled while saving so focus is kept; the ref ignores a second press. */}
            <Button
              type="submit"
              form={formId}
              className="flex-1 sm:flex-none"
              aria-busy={busy || undefined}
            >
              {busy ? 'Saving…' : editing ? 'Save changes' : 'Save'}
            </Button>
          </div>
        </div>
      }
    >
      {form}
    </ResponsiveModal>
  );
}
