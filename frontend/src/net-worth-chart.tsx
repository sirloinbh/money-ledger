import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  type TooltipContentProps,
  XAxis,
  YAxis,
} from 'recharts';

import { EmptyChart } from './chart-boundary';
import { formatWon } from './format';
import { dayLabel, dayValue, type Snapshot, timeTicks, wonAxisLabel } from './net-worth';

// #49 Net worth over time (decisions 2026-11-10). The x axis is real time, so days without a save
// keep their width and the line joins the saved days on either side; nothing is drawn as 0. Every saved day has
// a dot.
// #458 Assets and liabilities are areas under the net worth line; the three differ by line dash as well as colour. The exact values are in the table under the chart, so the chart is one image for screen readers.
// Colors: --chart-series-1 (index.css) for the line, text tokens for every label.

type Point = Snapshot & { day: number };

const oneDay = 86_400_000;

function NetWorthTooltip({ active, payload }: TooltipContentProps) {
  const point = active ? (payload[0]?.payload as Point | undefined) : undefined;
  if (!point) return null;
  return (
    <div className="rounded-md border bg-popover px-3 py-2 text-body-sm text-popover-foreground shadow-sm">
      <p className="font-medium">{dayLabel(point.date)}</p>
      <p className="tabular-nums">Net worth {formatWon(point.netKrw)}</p>
      <p className="text-muted-foreground tabular-nums">
        Assets {formatWon(point.assetsKrw)} · Liabilities {formatWon(point.debtsKrw)}
      </p>
      {point.uncounted > 0 ? (
        <p className="text-muted-foreground">{point.uncounted} left out</p>
      ) : null}
    </div>
  );
}

/**
 * `snapshots` oldest first, at least one. The axis runs from `from` (the period's first day, or the first save
 * for the whole history) to `to` (today).
 */
export function NetWorthChart({
  snapshots,
  from,
  to,
}: {
  snapshots: Snapshot[];
  from: string;
  to: string;
}) {
  const points: Point[] = snapshots.map((snapshot) => ({
    ...snapshot,
    day: dayValue(snapshot.date),
  }));
  const start = dayValue(from);
  // One day is no span: widen it so the single dot sits in the middle.
  const end = Math.max(dayValue(to), start + oneDay);
  const axis = timeTicks(start, end);
  const negative = snapshots.some((snapshot) => snapshot.netKrw < 0);
  const latest = snapshots.at(-1);
  if (!latest) return <EmptyChart />;
  return (
    <div className="flex flex-col gap-2">
      <ul aria-hidden className="flex flex-wrap gap-x-4 gap-y-1 text-caption text-muted-foreground">
        <li className="flex items-center gap-2">
          <span
            className="h-0 w-5 border-t-2 border-solid"
            style={{ borderColor: 'var(--chart-series-1)' }}
          />
          Net worth
        </li>
        <li className="flex items-center gap-2">
          <span
            className="h-0 w-5 border-t-2 border-dashed"
            style={{ borderColor: 'var(--chart-series-3)' }}
          />
          Assets
        </li>
        <li className="flex items-center gap-2">
          <span
            className="h-0 w-5 border-t-2 border-dotted"
            style={{ borderColor: 'var(--chart-series-2)' }}
          />
          Liabilities
        </li>
      </ul>
      <div
        role="img"
        aria-label={`Net worth area chart from ${dayLabel(from)} to ${dayLabel(to)}. ${snapshots.length} ${snapshots.length === 1 ? 'day' : 'days'} saved; the last one (${dayLabel(latest.date)}) is ${formatWon(latest.netKrw)}. Every value is in the table below.`}
        className="h-64 w-full sm:h-72"
      >
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart
            data={points}
            margin={{ top: 8, right: 16, bottom: 4, left: 0 }}
            accessibilityLayer={false}
          >
            <CartesianGrid vertical={false} stroke="var(--border)" strokeWidth={1} />
            <XAxis
              type="number"
              dataKey="day"
              domain={[start, end]}
              ticks={axis.ticks}
              tickFormatter={axis.label}
              tick={{ fill: 'var(--muted-foreground)', fontSize: 12 }}
              axisLine={{ stroke: 'var(--border)' }}
              tickLine={false}
              minTickGap={16}
            />
            <YAxis
              width={56}
              tickFormatter={wonAxisLabel(
                snapshots.flatMap((snapshot) => [
                  snapshot.netKrw,
                  snapshot.assetsKrw,
                  snapshot.debtsKrw,
                ]),
              )}
              tick={{ fill: 'var(--muted-foreground)', fontSize: 12 }}
              axisLine={false}
              tickLine={false}
              allowDecimals={false}
              domain={[(min: number) => Math.min(0, min), 'auto']}
            />
            {negative ? (
              <ReferenceLine y={0} stroke="var(--muted-foreground)" strokeWidth={1} />
            ) : null}
            <Tooltip
              content={NetWorthTooltip}
              cursor={{ stroke: 'var(--muted-foreground)', strokeWidth: 1 }}
              isAnimationActive={false}
            />
            <Area
              dataKey="assetsKrw"
              name="Assets"
              type="linear"
              stroke="var(--chart-series-3)"
              strokeWidth={1.5}
              strokeDasharray="6 4"
              fill="var(--chart-series-3)"
              fillOpacity={0.12}
              dot={false}
              activeDot={false}
              isAnimationActive={false}
            />
            <Area
              dataKey="debtsKrw"
              name="Liabilities"
              type="linear"
              stroke="var(--chart-series-2)"
              strokeWidth={1.5}
              strokeDasharray="2 3"
              fill="var(--chart-series-2)"
              fillOpacity={0.12}
              dot={false}
              activeDot={false}
              isAnimationActive={false}
            />
            <Line
              dataKey="netKrw"
              name="Net worth"
              type="linear"
              stroke="var(--chart-series-1)"
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="round"
              dot={{ r: 3, fill: 'var(--chart-series-1)', stroke: 'var(--card)', strokeWidth: 2 }}
              activeDot={{
                r: 5,
                fill: 'var(--chart-series-1)',
                stroke: 'var(--card)',
                strokeWidth: 2,
              }}
              isAnimationActive={false}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
