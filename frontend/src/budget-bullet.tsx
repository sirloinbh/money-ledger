import { cn } from './lib/utils';

// #457 One budget as a bullet bar: the bar is what was spent, the line across the track is the budget. The track runs
// to the larger of the two plus a margin, so spending past the budget shows as a bar that crosses the line. The state
// is also in words and an icon next to it, so the colour is never the only signal; the bar repeats the text beside it
// and is hidden from screen readers.

export function BudgetBullet({
  spent,
  budget,
  flagged,
}: {
  spent: number;
  budget: number;
  /** Reached or over the budget, from the server's status. */
  flagged: boolean;
}) {
  const scale = Math.max(spent, budget, 1) * 1.12;
  const bar = Math.min(100, (spent / scale) * 100);
  const line = Math.min(100, (budget / scale) * 100);
  return (
    <div aria-hidden data-slot="budget-bullet" className="relative h-4 w-full rounded-sm bg-muted">
      <div
        className={cn(
          'absolute top-1/2 h-2 -translate-y-1/2 rounded-sm',
          flagged && 'bg-destructive',
        )}
        style={{ width: `${bar}%`, background: flagged ? undefined : 'var(--chart-series-1)' }}
      />
      <div
        className="absolute inset-y-0 w-0.5 bg-foreground"
        style={{ left: `calc(${line}% - 1px)` }}
        data-slot="budget-line"
      />
    </div>
  );
}
