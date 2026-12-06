import { EmptyChart } from './chart-boundary';
import { LineChart } from './components/chart/chart';
import { formatWon } from './format';
import { monthLabel, type TrendMonth, trendSeries } from './trend-series';

// #41, #502 Income, expense and balance by month as three lines on one won axis, drawn by the kit LineChart
// (design-system 1.3.0). The kit names each line in its legend and tooltip and keeps the same values in a table for
// screen readers; the table under "View as table" (monthly-trend.tsx) shows them newest first.

/** "2026-11" → "26.11" on the axis and in the table. */
const shortMonth = (month: string) => `${month.slice(2, 4)}.${month.slice(5)}`;

export function TrendChart({ months }: { months: TrendMonth[] }) {
  const first = months[0]?.month;
  const last = months.at(-1)?.month;
  if (!first || !last) return <EmptyChart />;
  return (
    <LineChart
      title={`Monthly income, expense, and balance from ${monthLabel(first)} to ${monthLabel(last)}`}
      format={formatWon}
      series={trendSeries.map((series) => ({
        name: series.label,
        data: months.map((month) => ({ label: shortMonth(month.month), value: month[series.key] })),
      }))}
    />
  );
}
