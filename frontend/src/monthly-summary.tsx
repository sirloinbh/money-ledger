import { Scale, TrendingDown, TrendingUp } from 'lucide-react';
import { useRef, useState } from 'react';
import { useSearchParams } from 'react-router';

import { categoryLabel } from './category-label';
import { ChartBoundary } from './chart-boundary';
import { KpiCard } from './components/kpi-card/kpi-card';
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from './components/table/table';
import { Button } from './components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from './components/ui/card';
import { shiftMonth } from './entry-filters-state';
import { formatWon } from './format';
import { lazyChart } from './lazy-chart';
import { ledgerKeys, usePagedRead } from './ledger-query';
import { serviceToday } from './lib/format';
import { ICON_SIZE } from './lib/icons';
import { cn } from './lib/utils';
import { changeOf } from './summary-change';
import { readSummaryMonth } from './summary-month';
import { monthLabel } from './trend-series';
import { type Flow, waterfallSteps } from './waterfall-model';

// #40 One month at a glance: income, expense, balance, and the expense by category as a horizontal bar chart
// with the same values in a table. The month is in the address (`?month=2026-11`, default this month in Seoul),
// next to the entry list filters.

export type CategoryShare = {
  categoryId: number | null;
  name: string;
  hidden: boolean;
  amount: number;
  /** Percent of the month's expense with one decimal, from the server: "35.2". */
  share: string;
};
type Summary = {
  month: string;
  income: number;
  expense: number;
  balance: number;
  /** Where the money went; absent from a server that is not updated yet. */
  flow?: Flow;
  /** The month before, for the change on the cards; absent from a server that is not updated yet. */
  previous?: { income: number; expense: number; balance: number };
  categories: CategoryShare[];
};

// Recharts is large: the chart loads in its own file when a month with expense is shown, not with the app.
// After a failed download, ChartBoundary (#202) loads the file again on the next try; a drawing error is logged.
const chart = lazyChart(() =>
  import('./category-share-chart').then((module) => module.CategoryShareChart),
);
const waterfall = lazyChart(() =>
  import('./waterfall-chart').then((module) => module.WaterfallChart),
);

/** The totals reload by themselves when entries or categories change elsewhere on the page (`ledgerKey`, #213). */
export function MonthlySummary() {
  const [searchParams, setSearchParams] = useSearchParams();
  const today = serviceToday();
  const month = readSummaryMonth(searchParams, today);
  const {
    query,
    data: summary,
    failed,
  } = usePagedRead<Summary>(ledgerKeys.summary(month), `/api/ledger/summary?month=${month}`);
  // Bumped by Try again so a chart that failed to load is tried again.
  const [attempt, setAttempt] = useState(0);
  const title = useRef<HTMLHeadingElement>(null);

  const goMonth = (next: string) =>
    setSearchParams((prev) => {
      const params = new URLSearchParams(prev);
      if (next === today.slice(0, 7)) params.delete('month');
      else params.set('month', next);
      return params;
    });

  // While another month loads, the previous one stays dimmed so the buttons and focus hold. If that load
  // fails, the previous month is not shown at all: under the new month's name it would read as its numbers.
  const shown = summary;
  const loading = summary !== undefined && summary.month !== month;
  const retry = () => {
    // The retry button goes away at once: focus the section title instead of losing it.
    title.current?.focus();
    setAttempt((count) => count + 1);
    void query.refetch();
  };

  return (
    <section aria-labelledby="summary-title" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="summary-title" ref={title} tabIndex={-1} className="outline-none">
          Monthly summary
        </h2>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label="Summary previous month"
            onClick={() => goMonth(shiftMonth(month, -1))}
          >
            Previous month
          </Button>
          <p aria-live="polite" className="min-w-24 text-center text-body-sm font-medium">
            {monthLabel(month)}
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label="Summary next month"
            onClick={() => goMonth(shiftMonth(month, 1))}
          >
            Next month
          </Button>
        </div>
      </div>
      {failed ? (
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-body-sm text-muted-foreground">Could not load the summary.</p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label="Retry loading summary"
            onClick={retry}
          >
            Try again
          </Button>
        </div>
      ) : null}
      {shown === undefined ? (
        failed ? null : (
          <p className="text-body-sm text-muted-foreground">Loading the summary</p>
        )
      ) : (
        <div
          aria-busy={loading || undefined}
          className={cn('flex flex-col gap-4', loading && 'opacity-60')}
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <KpiCard
              label="Income"
              value={formatWon(shown.income)}
              icon={<TrendingUp className={ICON_SIZE.inline} aria-hidden />}
              change={
                shown.previous ? changeOf(shown.income, shown.previous.income, true) : undefined
              }
              foot="Money received this month"
            />
            <KpiCard
              label="Expense"
              value={formatWon(shown.expense)}
              icon={<TrendingDown className={ICON_SIZE.inline} aria-hidden />}
              change={
                shown.previous ? changeOf(shown.expense, shown.previous.expense, false) : undefined
              }
              foot="Money spent this month"
            />
            <KpiCard
              label="Balance"
              value={formatWon(shown.balance)}
              icon={<Scale className={ICON_SIZE.inline} aria-hidden />}
              change={
                shown.previous ? changeOf(shown.balance, shown.previous.balance, true) : undefined
              }
              foot="Income − expense"
            />
          </div>
          {shown.flow ? (
            <Card>
              <CardHeader>
                <CardTitle asHeading="h3">Where the money went</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-4">
                <ChartBoundary
                  chart={waterfall}
                  message="Could not load the chart. Check the values in the table below."
                  key={`flow:${month}:${attempt}`}
                >
                  <waterfall.Chart flow={shown.flow} />
                </ChartBoundary>
                <FlowTable flow={shown.flow} />
              </CardContent>
            </Card>
          ) : null}
          <Card>
            <CardHeader>
              <CardTitle asHeading="h3">Expense by category</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              {shown.categories.length === 0 ? (
                <p className="text-body-sm text-muted-foreground">
                  There is no expense this month.
                </p>
              ) : (
                <>
                  <ChartBoundary
                    chart={chart}
                    message="Could not load the chart. Check the values in the table below."
                    key={`${month}:${attempt}`}
                  >
                    <chart.Chart categories={shown.categories} />
                  </ChartBoundary>
                  <ShareTable categories={shown.categories} total={shown.expense} />
                </>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </section>
  );
}

/** The chart's values as text: every category with its amount and share. */
function ShareTable({ categories, total }: { categories: CategoryShare[]; total: number }) {
  return (
    <Table label="Expense amounts and shares by category">
      <TableCaption className="sr-only">Expense amounts and shares by category</TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead scope="col">Category</TableHead>
          <TableHead scope="col" numeric>
            Amount
          </TableHead>
          <TableHead scope="col" numeric>
            Share
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {categories.map((category) => (
          <TableRow key={category.categoryId ?? 'none'}>
            <TableHead scope="row" className="break-words">
              {category.hidden
                ? `${categoryLabel(category.name)} (hidden)`
                : categoryLabel(category.name)}
            </TableHead>
            <TableCell numeric>{formatWon(category.amount)}</TableCell>
            <TableCell numeric>{category.share}%</TableCell>
          </TableRow>
        ))}
      </TableBody>
      <tfoot>
        <TableRow>
          <TableHead scope="row">Total</TableHead>
          <TableCell numeric>{formatWon(total)}</TableCell>
          <TableCell numeric>{total > 0 ? '100%' : '-'}</TableCell>
        </TableRow>
      </tfoot>
    </Table>
  );
}

/** The waterfall's values as text: every step, and what is left over. Savings are not spending. */
function FlowTable({ flow }: { flow: Flow }) {
  return (
    <Table label="Income, deductions and what is left over">
      <TableCaption className="sr-only">Income, deductions and what is left over</TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead scope="col">Step</TableHead>
          <TableHead scope="col" numeric>
            Amount
          </TableHead>
          <TableHead scope="col" numeric>
            Running total
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {waterfallSteps(flow).map((step) => (
          <TableRow key={step.id}>
            <TableHead scope="row">{step.label}</TableHead>
            <TableCell numeric>
              {step.kind === 'deduction' ? '−' : ''}
              {formatWon(step.amount)}
            </TableCell>
            <TableCell numeric>{formatWon(step.to)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
