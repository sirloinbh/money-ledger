import { useState } from 'react';

import { Card, CardContent, CardHeader, CardTitle } from './components/ui/card';
import { Label } from './components/ui/label';
import { Notice } from './components/ui/notice';
import { selectClass } from './entry-filters-state';
import { formatWon } from './format';
import { serviceToday } from './lib/format';
import { apiKey, useApiQuery } from './lib/query';
import { useNotice } from './lib/use-notice';
import { useLoadError } from './query-reads';

// #430 Government support received: the yearly total and the monthly totals of the income category
// "Government support". Later cards add marking a deposit (#431), reminders (#432) and the program lookup (#433).

type Summary = {
  year: number;
  categoryFound: boolean;
  total: number;
  months: { month: number; total: number }[];
};

export function GovernmentSupport() {
  const thisYear = Number(serviceToday().slice(0, 4));
  const [year, setYear] = useState(thisYear);
  const read = useApiQuery<Summary>(
    apiKey('/api/ledger', 'support', 'summary', String(year)),
    `/api/ledger/support/summary?year=${year}`,
  );
  const notice = useNotice();
  useLoadError(read.error, notice.error, 'Could not load the government support total');
  const data = read.data;

  return (
    <section aria-labelledby="support-title" className="flex flex-col gap-4">
      <Card>
        <CardHeader>
          <CardTitle asHeading="h2" id="support-title">
            Government support
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <Notice id="support-notice" notice={notice.notice} />
          <div className="flex flex-col gap-2 sm:max-w-xs">
            <Label htmlFor="support-year">Year</Label>
            <select
              id="support-year"
              className={selectClass}
              value={year}
              onChange={(event) => setYear(Number(event.target.value))}
            >
              {[thisYear, thisYear - 1, thisYear - 2].map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
          </div>
          {!data ? (
            notice.notice?.kind === 'error' ? null : (
              <p role="status" className="text-body-sm text-muted-foreground">
                Loading the support total
              </p>
            )
          ) : (
            <>
              {!data.categoryFound ? (
                <p role="status" className="rounded-xl border p-3">
                  The Government support category is missing or renamed, so nothing is counted.
                </p>
              ) : null}
              <p className="flex justify-between gap-4 rounded-xl border p-4">
                <span>Support received in {data.year}</span>
                <strong className="tabular-nums">{formatWon(data.total)}</strong>
              </p>
              <ul className="grid gap-x-6 gap-y-1 sm:grid-cols-2" aria-label="Support by month">
                {data.months.map((entry) => (
                  <li key={entry.month} className="flex justify-between gap-4">
                    <span>{`${data.year}-${String(entry.month).padStart(2, '0')}`}</span>
                    <span className="tabular-nums">{formatWon(entry.total)}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </CardContent>
      </Card>
    </section>
  );
}
