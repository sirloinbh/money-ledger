import { keepPreviousData, useQuery } from '@tanstack/react-query';

import { requestJson } from './lib/api';
import { serviceToday } from './lib/format';
import { netWorthPath, periodStart, type Snapshot } from './net-worth';
import { portfolioKeys } from './portfolio-query';

// #458 The recent total of each asset type, for the sparkline next to its total on the asset list. It reads the same
// saved days as the net worth card's first period (3 months). It only reads: saving today is the card's job. Types are kept from the
// day the app started saving them (migration 067); a type with fewer than two saved days has no line. A failed read
// is quiet: the list works without the lines.

const period = '3m';

export type TypeTrend = { values: number[]; first: number; last: number };

export function useTypeTrends() {
  const from = periodStart(serviceToday(), period);
  const query = useQuery({
    // Under the net worth keys, so a save of the net worth reloads it too.
    queryKey: [...portfolioKeys.netWorth(from), 'types'],
    queryFn: ({ signal }) =>
      requestJson<{ snapshots: Snapshot[] }>(from ? `${netWorthPath}?from=${from}` : netWorthPath, {
        signal,
      }),
    placeholderData: keepPreviousData,
  });
  return trendsOf(query.data?.snapshots ?? []);
}

/** The values of each type over the saved days that have it, oldest first, for types with two or more days. */
export function trendsOf(snapshots: { types?: Record<string, number> | undefined }[]) {
  const byType = new Map<string, number[]>();
  for (const snapshot of snapshots) {
    for (const [type, amount] of Object.entries(snapshot.types ?? {})) {
      byType.set(type, [...(byType.get(type) ?? []), amount]);
    }
  }
  const trends = new Map<string, TypeTrend>();
  for (const [type, values] of byType) {
    const first = values[0];
    const last = values[values.length - 1];
    if (values.length >= 2 && first !== undefined && last !== undefined) {
      trends.set(type, { values, first, last });
    }
  }
  return trends;
}

/** "Last 3 months: up 12%", "…: down ₩…" or "…: no change", for the sparkline's label. */
export function trendLabel({ first, last }: TypeTrend) {
  if (last === first) return 'Last 3 months: no change';
  const direction = last > first ? 'up' : 'down';
  if (first === 0) return `Last 3 months: ${direction} from zero`;
  return `Last 3 months: ${direction} ${Math.round((Math.abs(last - first) * 100) / Math.abs(first))}%`;
}
