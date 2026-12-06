import { type FormEvent, useState } from 'react';

import { categoryLabel } from './category-label';
import { Badge } from './components/ui/badge';
import { Button } from './components/ui/button';
import { Input } from './components/ui/input';
import { Label } from './components/ui/label';
import { NativeSelect } from './components/ui/native-select';
import {
  type FilterCategory,
  type Filters,
  kindLabel,
  monthRange,
  periodLabel,
  quickRanges,
  shiftMonth,
  wholeMonth,
} from './entry-filters-state';
import { CloseIcon, ExpandIcon, FilterIcon } from './lib/icons';

// #39 The filter form above the entry list; what the filters mean is in entry-filters-state.ts.

/** The month the period starts in, or this month when it has no start. */
const baseMonth = (filters: Filters, today: string) => (filters.from || today).slice(0, 7);

export function EntryFilters({
  filters,
  categories,
  today,
  onApply,
}: {
  filters: Filters;
  categories: FilterCategory[];
  today: string;
  onApply: (filters: Filters) => void;
}) {
  // What is typed is applied with Apply; the month buttons and Reset apply at once.
  const [draft, setDraft] = useState(filters);
  const [applied, setApplied] = useState(filters);
  const [invalid, setInvalid] = useState(false);
  // On a phone the form is folded behind the Filters button; from the sm breakpoint it is always shown.
  const [open, setOpen] = useState(false);
  // The address changed (month button, back button, a save elsewhere): show what is applied.
  if (applied !== filters) {
    setApplied(filters);
    setDraft(filters);
    setInvalid(false);
  }

  const change = (patch: Partial<Filters>) => {
    setInvalid(false);
    setDraft((current) => ({ ...current, ...patch }));
  };
  const apply = (next: Filters) => onApply({ ...next, page: 1 });
  // Only the month changes: kind, category and search text typed but not applied stay unapplied (#198).
  const goMonth = (month: string) => apply({ ...filters, ...monthRange(month) });
  // The address may already hold these values, so the form clears what is typed itself.
  const reset = () => {
    const defaults: Filters = {
      ...monthRange(today.slice(0, 7)),
      kind: '',
      category: '',
      q: '',
      page: 1,
    };
    setDraft(defaults);
    setInvalid(false);
    apply(defaults);
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (draft.from && draft.to && draft.from > draft.to) {
      setInvalid(true);
      return;
    }
    apply(draft);
  };

  const thisMonth = monthRange(today.slice(0, 7));
  const chips: { key: string; label: string; name: string; clear: Partial<Filters> }[] = [];
  if (filters.from !== thisMonth.from || filters.to !== thisMonth.to) {
    const label = periodLabel(filters);
    chips.push({ key: 'period', label: `Period: ${label}`, name: label, clear: thisMonth });
  }
  if (filters.kind) {
    const label = kindLabel[filters.kind];
    chips.push({ key: 'kind', label, name: label, clear: { kind: '' } });
  }
  if (filters.category) {
    const found = categories.find((c) => String(c.id) === filters.category);
    let label = `Category ${filters.category}`;
    if (filters.category === 'none') label = 'Uncategorized';
    else if (found) label = categoryLabel(found.name);
    chips.push({ key: 'category', label, name: label, clear: { category: '' } });
  }
  if (filters.q) {
    chips.push({ key: 'q', label: `Search: ${filters.q}`, name: filters.q, clear: { q: '' } });
  }
  const quick = quickRanges(today);

  const choices = categories.filter((category) => !draft.kind || category.kind === draft.kind);
  const month = baseMonth(filters, today);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p aria-live="polite" className="text-heading-sm font-semibold">
          {periodLabel(filters)}
        </p>
        <div className="flex gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => goMonth(shiftMonth(month, -1))}
          >
            Previous month
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => goMonth(today.slice(0, 7))}
          >
            This month
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => goMonth(shiftMonth(month, 1))}
          >
            Next month
          </Button>
        </div>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-2">
          <Label htmlFor="filter-month">Month</Label>
          <Input
            id="filter-month"
            type="month"
            min="1900-01"
            max="2100-12"
            value={wholeMonth(filters)}
            onChange={(event) => {
              if (/^\d{4}-\d{2}$/.test(event.target.value)) goMonth(event.target.value);
            }}
          />
        </div>
        <div role="group" aria-label="Quick periods" className="flex flex-wrap gap-2">
          {quick.map((range) => {
            const pressed = filters.from === range.from && filters.to === range.to;
            return (
              <Button
                key={range.id}
                type="button"
                size="sm"
                variant={pressed ? 'default' : 'outline'}
                aria-pressed={pressed}
                onClick={() => apply({ ...filters, from: range.from, to: range.to })}
              >
                {range.label}
              </Button>
            );
          })}
        </div>
      </div>
      {chips.length > 0 ? (
        <ul aria-label="Applied filters" className="flex flex-wrap gap-2">
          {chips.map((chip) => (
            <li key={chip.key}>
              <Badge variant="secondary" className="gap-1 pr-1">
                {chip.label}
                <button
                  type="button"
                  aria-label={`Remove filter ${chip.name}`}
                  className="inline-flex size-6 cursor-pointer items-center justify-center rounded-full outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50 pointer-coarse:size-8"
                  onClick={() => apply({ ...filters, ...chip.clear })}
                >
                  <CloseIcon aria-hidden="true" />
                </button>
              </Badge>
            </li>
          ))}
        </ul>
      ) : null}
      <Button
        type="button"
        variant="outline"
        className="w-fit sm:hidden"
        aria-expanded={open}
        aria-controls="entry-filter-form"
        onClick={() => setOpen((current) => !current)}
      >
        <FilterIcon aria-hidden="true" />
        {chips.length > 0 ? `Filters (${chips.length})` : 'Filters'}
        <ExpandIcon aria-hidden="true" className={open ? 'rotate-180' : undefined} />
      </Button>
      <form
        id="entry-filter-form"
        aria-label="Entry filters"
        onSubmit={submit}
        className={`${open ? 'grid' : 'hidden'} grid-cols-2 gap-3 rounded-xl border p-4 sm:grid lg:grid-cols-6`}
      >
        <div className="flex flex-col gap-2">
          <Label htmlFor="filter-from">Start date</Label>
          <Input
            id="filter-from"
            type="date"
            value={draft.from}
            aria-invalid={invalid || undefined}
            aria-describedby={invalid ? 'filter-error' : undefined}
            onChange={(event) => change({ from: event.target.value })}
          />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="filter-to">End date</Label>
          <Input
            id="filter-to"
            type="date"
            value={draft.to}
            aria-invalid={invalid || undefined}
            aria-describedby={invalid ? 'filter-error' : undefined}
            onChange={(event) => change({ to: event.target.value })}
          />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="filter-kind">Kind</Label>
          <NativeSelect
            id="filter-kind"
            value={draft.kind}
            onChange={(event) => {
              const kind = event.target.value as Filters['kind'];
              // A category of the other kind would match nothing.
              const keep =
                !kind ||
                draft.category === '' ||
                draft.category === 'none' ||
                categories.some((c) => String(c.id) === draft.category && c.kind === kind);
              change({ kind, category: keep ? draft.category : '' });
            }}
          >
            <option value="">All</option>
            <option value="expense">Expense</option>
            <option value="income">Income</option>
          </NativeSelect>
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="filter-category">Category</Label>
          <NativeSelect
            id="filter-category"
            value={draft.category}
            onChange={(event) => change({ category: event.target.value })}
          >
            <option value="">All</option>
            <option value="none">Uncategorized</option>
            {choices.map((category) => (
              <option key={category.id} value={category.id}>
                {[
                  categoryLabel(category.name),
                  draft.kind ? '' : `(${kindLabel[category.kind]})`,
                  category.hidden ? '(hidden)' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="col-span-2 flex flex-col gap-2">
          <Label htmlFor="filter-q">Search</Label>
          <Input
            id="filter-q"
            type="search"
            maxLength={50}
            value={draft.q}
            onChange={(event) => change({ q: event.target.value })}
          />
        </div>
        {invalid ? (
          <p id="filter-error" role="alert" className="col-span-full text-body-sm text-destructive">
            Start date is after the end date
          </p>
        ) : null}
        <div className="col-span-full flex gap-2">
          <Button type="submit">Apply</Button>
          <Button type="button" variant="ghost" onClick={reset}>
            Reset
          </Button>
        </div>
      </form>
    </div>
  );
}
