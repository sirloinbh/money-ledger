import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { ChartBoundary } from './chart-boundary';
import { DataTable } from './components/table/data-table';
import { Button } from './components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './components/ui/card';
import { Label } from './components/ui/label';
import { NativeSelect } from './components/ui/native-select';
import { Notice } from './components/ui/notice';
import { formatWon } from './format';
import { lazyChart } from './lazy-chart';
import { type RequestError, requestJson } from './lib/api';
import { plural, serviceToday } from './lib/format';
import { useNotice } from './lib/use-notice';
import { cn } from './lib/utils';
import {
  dayLabel,
  fetchNetWorth,
  netWorthPath,
  type Period,
  periods,
  periodStart,
  type Snapshot,
} from './net-worth';
import { portfolioKeys } from './portfolio-query';
import { refreshReads } from './query-reads';

// #49 "Net worth trend" under the asset allocation card (decisions 2026-11-10). The saved days of a period as a line
// and a table; days without a save are not filled in. "Save current values" saves today's totals again.
// #458 A range of the saved days can be picked to zoom the chart and narrow the table; the period buttons are the quick chips.

// Recharts is large: the chart loads in its own file when there is something to draw, not with the app.
// After a failed download, ChartBoundary (#202) loads the file again on the next try; a drawing error is logged.
const chart = lazyChart(() => import('./net-worth-chart').then((module) => module.NetWorthChart));

type List = { today: string; snapshots: Snapshot[] };

export function NetWorthHistory() {
  const [period, setPeriod] = useState<Period>('3m');
  const [saving, setSaving] = useState(false);
  // #458 The zoom: the first and last saved day shown. A day that is not in the list (another period, a reload) means no zoom.
  const [zoom, setZoom] = useState<{ from: string; to: string } | null>(null);
  // Bumped by Try again and by a save, so a chart that failed to load is loaded again.
  const [attempt, setAttempt] = useState(0);
  const client = useQueryClient();
  const notice = useNotice();
  const { error: showError, status: showStatus } = notice;

  const today = serviceToday();
  const from = periodStart(today, period);

  // #278 The list of another period stays (dimmed) while the chosen one loads; once that load fails there is no
  // list, so the old period's records are not shown under the new period's dates.
  const query = useQuery<List, RequestError>({
    queryKey: portfolioKeys.netWorth(from ?? undefined),
    // Today's save from opening the app goes first, so today is in the list.
    queryFn: ({ signal }) => fetchNetWorth(from, signal),
    placeholderData: keepPreviousData,
  });
  const failed = query.isError && !query.isFetching;

  const saveNow = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const { snapshot } = await requestJson<{ snapshot: Snapshot }>(netWorthPath, {
        method: 'POST',
      });
      showStatus(
        `Saved the net worth of ${formatWon(snapshot.netKrw)} for ${dayLabel(snapshot.date)}`,
      );
      setAttempt((value) => value + 1);
      await refreshReads(client, portfolioKeys.netWorthAll());
    } catch (cause) {
      showError(cause, 'Could not save the net worth');
    } finally {
      setSaving(false);
    }
  };

  // The list of another period stays (dimmed) while the chosen one loads; once that load fails it is hidden, so
  // the old period's records are not shown under the new period's dates.
  const shown = query.data;
  const loading = query.isPlaceholderData;
  // The axis starts at the period's first day, or at the first save for the whole history.
  const axisFrom = from ?? shown?.snapshots[0]?.date ?? today;
  const days = shown?.snapshots ?? [];
  const zoomed =
    zoom &&
    zoom.from <= zoom.to &&
    days.some((d) => d.date === zoom.from) &&
    days.some((d) => d.date === zoom.to)
      ? zoom
      : null;
  const visible = zoomed ? days.filter((d) => d.date >= zoomed.from && d.date <= zoomed.to) : days;

  return (
    <Card>
      <CardHeader>
        <CardTitle asHeading="h2">Net worth trend</CardTitle>
        <CardDescription>
          On each day you open the app, its net worth (total assets − total liabilities) is saved
          once. Saving again the same day replaces that day. Days without a save join the days on
          either side.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div role="group" aria-label="Net worth period" className="flex gap-1">
            {periods.map((item) => (
              <Button
                key={item.id}
                type="button"
                size="sm"
                variant={item.id === period ? 'default' : 'outline'}
                aria-pressed={item.id === period}
                onClick={() => {
                  setPeriod(item.id);
                  setZoom(null);
                }}
              >
                {item.label}
              </Button>
            ))}
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={saving}
            onClick={() => void saveNow()}
          >
            {saving ? 'Saving…' : 'Save current values'}
          </Button>
        </div>
        <Notice notice={notice.notice} />
        <p aria-live="polite" className="text-body-sm text-muted-foreground">
          {from ? `${dayLabel(from)} – ${dayLabel(today)}` : `All records – ${dayLabel(today)}`}
        </p>
        {failed ? (
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-body-sm text-muted-foreground">
              Could not load the net worth records.
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-label="Try loading the net worth records again"
              onClick={() => {
                setAttempt((value) => value + 1);
                void query.refetch();
              }}
            >
              Try again
            </Button>
          </div>
        ) : null}
        {shown === undefined ? (
          failed ? null : (
            <p className="text-body-sm text-muted-foreground">Loading the net worth records</p>
          )
        ) : (
          <div
            aria-busy={loading || undefined}
            className={cn('flex flex-col gap-4', loading && 'opacity-60')}
          >
            {shown.snapshots.length === 0 ? (
              <p className="text-body-sm text-muted-foreground">No records in this period.</p>
            ) : (
              <>
                <ChartBoundary
                  chart={chart}
                  message="Could not load the chart. Check the values in the table below."
                  key={`${period}:${attempt}`}
                >
                  <chart.Chart
                    snapshots={visible}
                    from={zoomed ? zoomed.from : axisFrom}
                    to={zoomed ? zoomed.to : today}
                  />
                </ChartBoundary>
                {shown.snapshots.length > 2 ? (
                  <ZoomRange
                    days={shown.snapshots}
                    zoom={zoomed}
                    visible={visible}
                    onZoom={setZoom}
                  />
                ) : null}
                <details>
                  <summary className="cursor-pointer text-body-sm font-medium">
                    Show as a table ({plural(visible.length, 'day')})
                  </summary>
                  <SnapshotTable snapshots={visible} />
                </details>
              </>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/**
 * #458 Zoom into a range of the saved days: the chart and the table below follow it. Two lists of the saved days
 * (a first and a last day) work with a keyboard, a screen reader and a phone; the status says what the range shows.
 */
function ZoomRange({
  days,
  zoom,
  visible,
  onZoom,
}: {
  days: Snapshot[];
  zoom: { from: string; to: string } | null;
  visible: Snapshot[];
  onZoom: (zoom: { from: string; to: string } | null) => void;
}) {
  const firstDay = days[0];
  const lastDay = days.at(-1);
  // No saved day, nothing to zoom into.
  if (!firstDay || !lastDay) return null;
  const from = zoom?.from ?? firstDay.date;
  const to = zoom?.to ?? lastDay.date;
  const start = visible[0];
  const end = visible[visible.length - 1];
  const change = start && end ? end.netKrw - start.netKrw : 0;
  return (
    <div role="group" aria-label="Zoom into a range of days" className="flex flex-col gap-2">
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1">
          <Label htmlFor="zoom-from">Zoom from</Label>
          <NativeSelect
            id="zoom-from"
            value={from}
            onChange={(event) => {
              const next = event.target.value;
              onZoom({ from: next, to: next > to ? next : to });
            }}
          >
            {days.map((day) => (
              <option key={day.date} value={day.date}>
                {dayLabel(day.date)}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="zoom-to">Zoom to</Label>
          <NativeSelect
            id="zoom-to"
            value={to}
            onChange={(event) => {
              const next = event.target.value;
              onZoom({ from: next < from ? next : from, to: next });
            }}
          >
            {days.map((day) => (
              <option key={day.date} value={day.date}>
                {dayLabel(day.date)}
              </option>
            ))}
          </NativeSelect>
        </div>
        {zoom ? (
          <Button type="button" size="sm" variant="outline" onClick={() => onZoom(null)}>
            Reset zoom
          </Button>
        ) : null}
      </div>
      <p role="status" className="text-body-sm text-muted-foreground tabular-nums">
        {zoom
          ? `Showing ${plural(visible.length, 'day')}, ${dayLabel(from)} – ${dayLabel(to)}. Net worth ${change === 0 ? 'did not change' : `${change > 0 ? 'rose' : 'fell'} ${formatWon(Math.abs(change))}`}.`
          : `Showing all ${plural(visible.length, 'day')}.`}
      </p>
    </div>
  );
}

/** Every saved day, newest first; any column sorts and a long history is paged. The unit is in the column headings so four columns fit on a phone. */
function SnapshotTable({ snapshots }: { snapshots: Snapshot[] }) {
  return (
    <DataTable
      caption="Net worth, assets, and liabilities by date"
      rows={[...snapshots].reverse()}
      rowKey={(snapshot) => snapshot.date}
      filterable={false}
      columnToggle={false}
      pageSize={12}
      columns={[
        {
          id: 'date',
          header: 'Date',
          value: (snapshot) => snapshot.date,
          cell: (snapshot) => (
            <span className="whitespace-nowrap">
              {dayLabel(snapshot.date)}
              {snapshot.uncounted > 0 ? (
                <span className="block text-caption text-muted-foreground">
                  {plural(snapshot.uncounted, 'item')} left out
                </span>
              ) : null}
            </span>
          ),
        },
        {
          id: 'net',
          header: 'Net worth (₩)',
          numeric: true,
          value: (snapshot) => snapshot.netKrw,
          cell: (snapshot) => number(snapshot.netKrw),
        },
        {
          id: 'assets',
          header: 'Assets (₩)',
          numeric: true,
          value: (snapshot) => snapshot.assetsKrw,
          cell: (snapshot) => number(snapshot.assetsKrw),
        },
        {
          id: 'debts',
          header: 'Liabilities (₩)',
          numeric: true,
          value: (snapshot) => snapshot.debtsKrw,
          cell: (snapshot) => number(snapshot.debtsKrw),
        },
      ]}
    />
  );
}

const number = (value: number) => new Intl.NumberFormat('en-US').format(value);
