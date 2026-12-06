import { type FormEvent, useState } from 'react';

import { categoryLabel } from './category-label';
import { FilterChip } from './components/search-filter/filter-chip';
import { Button } from './components/ui/button';
import { isDate } from './components/ui/date-fields';
import { isMonth, rangeProblem } from './components/ui/date-range';
import { DateRangeField } from './components/ui/date-range-field';
import { Input } from './components/ui/input';
import { Label } from './components/ui/label';
import { MonthField } from './components/ui/month-field';
import { NativeSelect } from './components/ui/native-select';
import {
  type FilterCategory,
  type Filters,
  kindLabel,
  monthRange,
  periodLabel,
  shiftMonth,
} from './entry-filters-state';
import { FilterIcon } from './lib/icons';

// #39 The filter form above the entry list; what the filters mean is in entry-filters-state.ts.
// #456 A month picker and a date range picker with quick chips; the applied filters are chips that can be removed; on a
// phone the form hides behind a Filters button.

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
  // On a phone the form is closed until Filters is pressed; from the sm breakpoint it is always shown.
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
    const typed = [draft.from, draft.to].filter(Boolean);
    if (typed.some((day) => !isDate(day)) || (draft.from && draft.to && draft.from > draft.to)) {
      setInvalid(true);
      return;
    }
    apply(draft);
  };

  const choices = categories.filter((category) => !draft.kind || category.kind === draft.kind);
  const month = baseMonth(filters, today);
  const wholeMonth =
    filters.from && filters.to && monthRange(filters.from.slice(0, 7)).to === filters.to
      ? filters.from.slice(0, 7)
      : '';
  const [typedMonth, setTypedMonth] = useState<string | undefined>(undefined);
  const monthValue = typedMonth ?? wholeMonth;

  // The chips show what is applied, not what is typed.
  const categoryName = (value: string) => {
    if (value === 'none') return 'Uncategorized';
    const found = categories.find((category) => String(category.id) === value);
    return found ? categoryLabel(found.name) : value;
  };
  const chips = [
    ...(filters.kind ? [{ id: 'kind', label: 'Kind', value: kindLabel[filters.kind] }] : []),
    ...(filters.category
      ? [{ id: 'category', label: 'Category', value: categoryName(filters.category) }]
      : []),
    ...(filters.q ? [{ id: 'q', label: 'Search', value: filters.q }] : []),
    ...(wholeMonth ? [] : [{ id: 'period', label: 'Period', value: periodLabel(filters) }]),
  ];
  const remove = (id: string) => {
    const next = { ...filters };
    if (id === 'kind') next.kind = '';
    if (id === 'category') next.category = '';
    if (id === 'q') next.q = '';
    // Without a period the list is every date; removing the chip goes back to this month.
    if (id === 'period') Object.assign(next, monthRange(today.slice(0, 7)));
    setDraft((current) => ({ ...current, ...next, page: 1 }));
    apply(next);
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p aria-live="polite" className="text-heading-sm font-semibold">
          {periodLabel(filters)}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <MonthField
            label="Month"
            value={monthValue}
            today={today}
            className="w-44"
            onValueChange={(value) => {
              setTypedMonth(value);
              if (isMonth(value)) {
                setTypedMonth(undefined);
                goMonth(value);
              }
            }}
            onBlur={() => setTypedMonth(undefined)}
          />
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
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="self-start sm:hidden"
        aria-expanded={open}
        aria-controls="entry-filters-form"
        onClick={() => setOpen((current) => !current)}
      >
        <FilterIcon aria-hidden />
        {chips.length > 0 ? `Filters (${chips.length})` : 'Filters'}
      </Button>
      {chips.length > 0 ? (
        <ul aria-label="Applied filters" className="flex flex-wrap gap-2">
          {chips.map((chip) => (
            <li key={chip.id}>
              <FilterChip label={chip.label} value={chip.value} onRemove={() => remove(chip.id)} />
            </li>
          ))}
        </ul>
      ) : null}
      <form
        id="entry-filters-form"
        aria-label="Entry filters"
        onSubmit={submit}
        className={`${open ? 'grid' : 'hidden sm:grid'} grid-cols-2 gap-3 rounded-xl border p-4 lg:grid-cols-6`}
      >
        <DateRangeField
          label="Period"
          presets={['today', 'yesterday', 'last-7-days', 'last-month']}
          today={today}
          className="col-span-full"
          value={{ from: draft.from, to: draft.to }}
          onValueChange={(range) => change(range)}
        />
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
        {invalid && !rangeProblem({ from: draft.from, to: draft.to }) ? (
          <p id="filter-error" role="alert" className="col-span-full text-body-sm text-destructive">
            Enter the dates as YYYY-MM-DD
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
