import { type FormEvent, useEffect, useRef, useState } from 'react';

import { MAX_WON_TEXT } from '../../../shared/contract';
import { categoryLabel } from '../category-label';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { formatWon } from '../format';
import { dayText, type FixedCost, parseWon } from './model';

export function FixedCostRow({
  item,
  disabled,
  confirming,
  onEdit,
  onToggle,
  onConfirmOpen,
  onConfirmCancel,
  onConfirm,
  onInvalid,
}: {
  item: FixedCost;
  disabled: boolean;
  confirming: boolean;
  onEdit: () => void;
  onToggle: () => void;
  onConfirmOpen: () => void;
  onConfirmCancel: () => void;
  onConfirm: (amount: number) => Promise<void>;
  onInvalid: (message: string) => void;
}) {
  const [draft, setDraft] = useState('');
  const [invalid, setInvalid] = useState(false);
  const entry = item.entry;
  const inputId = `fixed-cost-${item.id}-actual`;
  // The form opens on the user's own click, so the field takes the focus.
  const actualInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (confirming) actualInput.current?.focus();
  }, [confirming]);

  const confirm = async (event: FormEvent) => {
    event.preventDefault();
    const amount = parseWon(draft);
    if (amount === undefined) {
      setInvalid(true);
      onInvalid(`Enter the actual amount as a whole number of won, up to ${MAX_WON_TEXT}`);
      return;
    }
    await onConfirm(amount);
  };

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-1">
          <p className="flex flex-wrap items-center gap-2 text-body-sm font-medium break-words">
            {item.name}
            {item.variable ? <Badge variant="outline">Variable</Badge> : null}
            {item.active ? null : <Badge variant="secondary">Stopped</Badge>}
            {item.categoryHidden ? <Badge variant="secondary">Category hidden</Badge> : null}
          </p>
          <p className="text-body-sm text-muted-foreground">
            {categoryLabel(item.categoryName)} · {dayText(item.dayOfMonth)} ·{' '}
            <span className="tabular-nums">{formatWon(item.amount)}</span>
            {item.variable ? ' first estimate' : ''}
          </p>
          {item.categoryHidden && item.active ? (
            <p className="text-body-sm text-muted-foreground">
              No entries are added while {categoryLabel(item.categoryName)} is hidden. Choose
              another category or show it again.
            </p>
          ) : null}
          <p className="text-body-sm">
            {entry === null ? (
              <span className="text-muted-foreground">No entry this month</span>
            ) : entry.estimated ? (
              <span>
                Estimate <span className="tabular-nums">{formatWon(entry.amount)}</span> on{' '}
                {entry.date} · needs the actual amount
              </span>
            ) : (
              <span>
                Added <span className="tabular-nums">{formatWon(entry.amount)}</span> on{' '}
                {entry.date}
              </span>
            )}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-1">
          {entry?.estimated && !confirming ? (
            <Button
              type="button"
              size="sm"
              aria-label={`Confirm ${item.name} amount`}
              disabled={disabled}
              onClick={() => {
                setDraft(String(entry.amount));
                setInvalid(false);
                onConfirmOpen();
              }}
            >
              Confirm amount
            </Button>
          ) : null}
          <Button
            type="button"
            size="sm"
            variant="ghost"
            aria-label={`Edit ${item.name}`}
            disabled={disabled}
            onClick={onEdit}
          >
            Edit
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            aria-label={item.active ? `Stop ${item.name}` : `Start ${item.name} again`}
            disabled={disabled}
            onClick={onToggle}
          >
            {item.active ? 'Stop' : 'Start again'}
          </Button>
        </div>
      </div>
      {confirming ? (
        <form className="flex flex-col gap-2" onSubmit={(event) => void confirm(event)}>
          <Label htmlFor={inputId}>{item.name} actual amount (KRW)</Label>
          <div className="flex flex-wrap gap-2">
            <Input
              id={inputId}
              ref={actualInput}
              inputMode="numeric"
              autoComplete="off"
              className="w-40"
              value={draft}
              aria-invalid={invalid || undefined}
              aria-describedby={invalid ? 'fixed-costs-notice' : undefined}
              onChange={(event) => {
                setInvalid(false);
                setDraft(event.target.value);
              }}
            />
            <Button type="submit" size="sm" disabled={disabled}>
              Save
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={onConfirmCancel}>
              Cancel
            </Button>
          </div>
        </form>
      ) : null}
    </>
  );
}
