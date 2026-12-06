import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  ResponsiveContainer,
  Tooltip,
  type TooltipContentProps,
  XAxis,
  YAxis,
} from 'recharts';

import { EmptyChart } from './chart-boundary';
import { formatWon } from './format';
import { type Flow, flowIsEmpty, type WaterfallStep, waterfallSteps } from './waterfall-model';

// #457 The month as a waterfall: income and the left over stand on the zero line, each deduction hangs from the running
// total. Drawn as stacked bars: an invisible base up to the lower end of the step, and the step on top. A bar that
// goes below zero (spending above the income) is drawn from zero down. The exact values are in the table below the chart
// (the chart is one image for screen readers). Colors: --chart-series-1 for totals, --chart-series-2 for deductions.

type Row = WaterfallStep & { base: number; size: number };

const rowOf = (step: WaterfallStep): Row => {
  if (step.kind === 'total') {
    // A negative total (spending above the income) is a bar that goes down from the zero line.
    return { ...step, base: 0, size: step.to };
  }
  const low = Math.min(step.from, step.to);
  const high = Math.max(step.from, step.to);
  // A step that crosses zero is drawn on the positive side only, up to the zero line; the table has the rest.
  return { ...step, base: Math.max(0, low), size: Math.max(0, high) - Math.max(0, low) };
};

const compactWon = (value: number) =>
  Math.abs(value) >= 10_000
    ? new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(
        value,
      )
    : new Intl.NumberFormat('en-US').format(value);

function StepTooltip({ active, payload }: TooltipContentProps) {
  const step = active ? (payload[0]?.payload as Row | undefined) : undefined;
  if (!step) return null;
  return (
    <div className="rounded-md border bg-popover px-3 py-2 text-body-sm text-popover-foreground shadow-sm">
      <p className="font-medium">{step.label}</p>
      <p className="tabular-nums">
        {step.kind === 'deduction' ? '−' : ''}
        {formatWon(step.amount)}
      </p>
    </div>
  );
}

export function WaterfallChart({ flow }: { flow: Flow }) {
  if (flowIsEmpty(flow)) return <EmptyChart />;
  const rows = waterfallSteps(flow).map(rowOf);
  return (
    <div
      role="img"
      aria-label={`Waterfall chart of the month. Income ${formatWon(flow.income)}, minus fixed costs ${formatWon(flow.fixedCosts)}, loan interest ${formatWon(flow.loans)}, savings ${formatWon(flow.savings)} and other spending ${formatWon(flow.otherSpending)}, leaves ${formatWon(flow.leftOver)}. All values are in the table below.`}
      className="h-64 w-full"
    >
      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          data={rows}
          margin={{ top: 20, right: 8, bottom: 4, left: 0 }}
          accessibilityLayer={false}
        >
          <CartesianGrid vertical={false} stroke="var(--border)" strokeWidth={1} />
          <XAxis
            dataKey="label"
            interval={0}
            tick={{ fill: 'var(--foreground)', fontSize: 12 }}
            axisLine={{ stroke: 'var(--border)' }}
            tickLine={false}
          />
          <YAxis
            tickFormatter={compactWon}
            width={48}
            tick={{ fill: 'var(--muted-foreground)', fontSize: 12 }}
            axisLine={false}
            tickLine={false}
          />
          <Tooltip
            content={StepTooltip}
            cursor={{ fill: 'var(--muted)', opacity: 0.5 }}
            isAnimationActive={false}
          />
          <Bar dataKey="base" stackId="flow" fill="transparent" isAnimationActive={false} />
          <Bar
            dataKey="size"
            stackId="flow"
            maxBarSize={48}
            radius={[4, 4, 0, 0]}
            isAnimationActive={false}
          >
            {rows.map((row) => (
              <Cell
                key={row.id}
                fill={row.kind === 'total' ? 'var(--chart-series-1)' : 'var(--chart-series-2)'}
              />
            ))}
            <LabelList
              dataKey="amount"
              position="top"
              formatter={(value) => compactWon(Number(value))}
              fill="var(--muted-foreground)"
              fontSize={12}
            />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
