import { BarChart } from './components/chart/chart';
import { formatWon } from './format';
import type { PeriodRow } from './period-data';

// #459 The expense of each of the 12 weeks as bars, with a band marking the average, so a rising or falling trend shows.
// The table under it keeps the exact income, expense and balance.

/** "2026-11-08" → "11.08" under a bar. */
const shortDay = (day: string) => `${day.slice(5, 7)}.${day.slice(8)}`;

export function TwelveWeeksChart({ rows }: { rows: PeriodRow[] }) {
  const average = rows.length ? rows.reduce((sum, row) => sum + row.expense, 0) / rows.length : 0;
  return (
    <div className="flex flex-col gap-2">
      <BarChart
        title="Weekly expense of the last 12 weeks"
        valueLabel="Expense (KRW)"
        format={formatWon}
        data={rows.map((row) => ({ label: shortDay(row.start), value: row.expense }))}
        {...(average > 0
          ? { band: { from: average * 0.98, to: average * 1.02, label: 'Average' } }
          : {})}
      />
      <p className="text-body-sm text-muted-foreground">
        Average: {formatWon(Math.round(average))} a week.
      </p>
    </div>
  );
}
