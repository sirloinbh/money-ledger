import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { Button } from './components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from './components/ui/card';
import { Input } from './components/ui/input';
import { Label } from './components/ui/label';
import { Notice } from './components/ui/notice';
import { selectClass } from './entry-filters-state';
import { formatWon } from './format';
import { refreshLedger } from './ledger-query';
import { serviceToday } from './lib/format';
import { apiKey, type ApiRequest, useApiMutation, useApiQuery } from './lib/query';
import { useNotice } from './lib/use-notice';
import { useLoadError } from './query-reads';
import { SupportPrograms } from './support-programs';
import { SupportReminders } from './support-reminders';

// #430 Government support received: the yearly total and the monthly totals of the income category
// "Government support". Later cards add marking a deposit (#431), reminders (#432) and the program lookup (#433).

type Summary = {
  year: number;
  categoryFound: boolean;
  total: number;
  months: { month: number; total: number }[];
  programs: { program: string; total: number; count: number }[];
  marked: { entryId: number; date: string; amount: number; program: string }[];
};
type Deposit = {
  id: number;
  date: string;
  amount: number;
  merchant: string | null;
  memo: string | null;
};

export function GovernmentSupport() {
  const thisYear = Number(serviceToday().slice(0, 4));
  const [year, setYear] = useState(thisYear);
  const read = useApiQuery<Summary>(
    apiKey('/api/ledger', 'support', 'summary', String(year)),
    `/api/ledger/support/summary?year=${year}`,
  );
  const deposits = useApiQuery<{ deposits: Deposit[] }>(
    apiKey('/api/ledger', 'support', 'deposits'),
    '/api/ledger/support/deposits',
  );
  const write = useApiMutation<unknown, ApiRequest>((request) => request);
  const client = useQueryClient();
  const [program, setProgram] = useState('');
  const [busy, setBusy] = useState(false);
  const notice = useNotice();
  const { error: showError, status: showStatus } = notice;
  useLoadError(read.error, showError, 'Could not load the government support total');
  useLoadError(deposits.error, showError, 'Could not load the latest deposits');
  const data = read.data;

  const run = async (request: ApiRequest, done: string, failed: string) => {
    if (busy) return;
    setBusy(true);
    try {
      await write.mutateAsync(request);
      showStatus(done);
      await refreshLedger(client);
    } catch (cause) {
      showError(cause, failed);
    } finally {
      setBusy(false);
    }
  };
  const mark = (deposit: Deposit) => {
    if (!program.trim()) {
      showError('Enter the program name first');
      return;
    }
    return run(
      { path: `/api/ledger/support/marks/${deposit.id}`, method: 'PUT', body: { program } },
      `Marked the deposit of ${formatWon(deposit.amount)} as support`,
      'Could not mark the deposit',
    );
  };
  const undo = (entry: Summary['marked'][number]) =>
    run(
      { path: `/api/ledger/support/marks/${entry.entryId}`, method: 'DELETE' },
      'Removed the support mark',
      'Could not remove the mark',
    );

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
              {data.programs.length > 0 ? (
                <ul className="flex flex-col gap-1" aria-label="Support by program">
                  {data.programs.map((entry) => (
                    <li key={entry.program} className="flex justify-between gap-4">
                      <span>{entry.program}</span>
                      <span className="tabular-nums">{formatWon(entry.total)}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
              {data.marked.length > 0 ? (
                <ul className="flex flex-col gap-2" aria-label="Marked deposits">
                  {data.marked.map((entry) => (
                    <li key={entry.entryId} className="flex items-center justify-between gap-4">
                      <span>
                        {entry.date} {entry.program} {formatWon(entry.amount)}
                      </span>
                      <Button
                        type="button"
                        variant="outline"
                        disabled={busy}
                        aria-label={`Remove the support mark of ${entry.date} ${formatWon(entry.amount)}`}
                        onClick={() => void undo(entry)}
                      >
                        Remove mark
                      </Button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </>
          )}
          <div className="flex flex-col gap-3 border-t pt-4">
            <h3 className="font-medium">Mark a deposit as support</h3>
            <div className="flex flex-col gap-2 sm:max-w-xs">
              <Label htmlFor="support-program">Program name</Label>
              <Input
                id="support-program"
                value={program}
                maxLength={100}
                onChange={(event) => setProgram(event.target.value)}
              />
            </div>
            {deposits.data && deposits.data.deposits.length === 0 ? (
              <p className="text-body-sm text-muted-foreground">No income deposits to mark.</p>
            ) : null}
            <ul className="flex flex-col gap-2" aria-label="Latest deposits">
              {(deposits.data?.deposits ?? []).map((deposit) => (
                <li key={deposit.id} className="flex items-center justify-between gap-4">
                  <span>
                    {deposit.date} {deposit.merchant || deposit.memo || 'Deposit'}{' '}
                    {formatWon(deposit.amount)}
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={busy}
                    aria-label={`Mark ${deposit.date} ${formatWon(deposit.amount)} as support`}
                    onClick={() => void mark(deposit)}
                  >
                    Mark as support
                  </Button>
                </li>
              ))}
            </ul>
          </div>
          <SupportReminders year={year} showError={showError} showStatus={showStatus} />
          <SupportPrograms />
        </CardContent>
      </Card>
    </section>
  );
}
