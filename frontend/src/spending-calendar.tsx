import { useNavigate } from 'react-router';

import { Heatmap } from './components/month-calendar/heatmap';
import { Skeleton } from './components/ui/skeleton';
import { monthRange } from './entry-filters-state';
import { formatWon } from './format';
import { usePeriods } from './period-data';
import { PeriodFailure } from './period-totals';
import { spendingBands, topDay } from './spending-heatmap';

// #459 The spending of one month as a calendar heatmap: the darker the square, the more was spent that day. A day opens
// its Day log. The heatmap labels each square with its amount, and the busiest day is also named in text.

export function SpendingCalendar({ month }: { month: string }) {
  const navigate = useNavigate();
  const { from, to } = monthRange(month);
  const days = Number(to.slice(8));
  const { query, rows, failed } = usePeriods(from, 'day', days);
  if (failed) return <PeriodFailure onRetry={() => void query.refetch()} />;
  if (!rows || rows[0]?.start !== from) {
    return (
      <div role="status" aria-busy="true">
        <span className="sr-only">Loading the spending calendar</span>
        <Skeleton className="h-28" />
      </div>
    );
  }
  const values = Object.fromEntries(rows.map((row) => [row.start, row.expense]));
  const top = topDay(rows);
  return (
    <div className="flex flex-col gap-2">
      <Heatmap
        label="Daily spending this month"
        unit="KRW"
        values={values}
        bands={spendingBands(rows.map((row) => row.expense))}
        from={from}
        to={to}
        onSelect={(day) => void navigate(`/?date=${day}`)}
      />
      <p className="text-body-sm text-muted-foreground">
        {top
          ? `Highest spending: ${top.start}, ${formatWon(top.expense)}.`
          : 'No spending recorded this month yet.'}
      </p>
    </div>
  );
}
