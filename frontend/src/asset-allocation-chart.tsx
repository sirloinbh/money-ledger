import { EmptyChart } from './chart-boundary';
import { DonutChart } from './components/chart/share-chart';
import { formatWon } from './format';

// #48 Asset allocation, by type and by asset (decision 2026-11-10: the same look as #40's chart).
// #458 Now a donut with the total in the middle and a legend that lists every slice with its amount and share (the
// kit's DonutChart): the drawing is decoration, so a slice's name, amount and percent are text, and slices also differ by
// marker shape. The largest slice is named above it. The exact values are in the table below. The kit chart is plain
// SVG; the file is still loaded on demand like the other charts.

/** `value` is the share as a number; the label shows `share` as the server sent it. */
export type AllocationBar = {
  key: string;
  name: string;
  amountKrw: number | null;
  share: string;
  value: number;
};

/** The amount, or a note when it is too large to show exactly (the table says the same). */
const amountText = (amount: number | null) =>
  amount === null ? 'Amount too large to show' : formatWon(amount);

/** `bars` largest first (an empty list draws nothing). `title` names what is spread (By type / By asset). */
export function AssetAllocationChart({ bars, title }: { bars: AllocationBar[]; title: string }) {
  const largest = bars[0];
  if (!largest) return <EmptyChart />;
  // A line whose amount is too large to show exactly is only in the table.
  const data = bars.flatMap((bar) =>
    bar.amountKrw === null ? [] : [{ label: bar.name, value: bar.amountKrw }],
  );
  return (
    <div className="flex flex-col gap-3">
      <p className="text-body-sm">
        Largest: <span className="font-medium">{largest.name}</span>{' '}
        <span className="text-muted-foreground tabular-nums">
          {amountText(largest.amountKrw)} ({largest.share}%)
        </span>
      </p>
      <DonutChart title={`${title} asset allocation`} data={data} format={formatWon} />
    </div>
  );
}
