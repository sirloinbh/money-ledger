import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';

import { Button } from '../components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import { Notice } from '../components/ui/notice';
import { addDueOnce, fixedCostsPath } from '../fixed-costs-api';
import { formatWon } from '../format';
import { ledgerKeys, refreshLedger } from '../ledger-query';
import { type RequestError, requestJson } from '../lib/api';
import { type ApiRequest, useApiMutation, useApiQuery } from '../lib/query';
import { useNotice } from '../lib/use-notice';
import { MonthStepper } from '../month-stepper';
import { monthLabel } from '../trend-series';
import { useSummaryMonth } from '../use-summary-month';
import { FixedCostForm } from './form';
import { Category, FixedCosts } from './model';
import { FixedCostRow } from './row';

/**
 * The totals reload with every ledger change (`ledgerKey`, #213), and a change here (which adds or changes entries)
 * reloads the other sections.
 */
export function FixedCostManager() {
  const { month, goMonth } = useSummaryMonth();
  const client = useQueryClient();
  // The first load waits for the entries the app adds when it opens (addDueOnce runs once per page load).
  const list = useQuery<FixedCosts, RequestError>({
    queryKey: ledgerKeys.fixedCosts(month),
    queryFn: async ({ signal }) => {
      await addDueOnce();
      return requestJson<FixedCosts>(`${fixedCostsPath}?month=${month}`, { signal });
    },
  });
  const cats = useApiQuery<{ categories: Category[] }>(
    ledgerKeys.categories(),
    '/api/ledger/categories',
  );
  const data = list.data;
  const categories = (cats.data?.categories ?? []).filter(
    (category) => category.kind === 'expense',
  );
  // Either load failing makes the card say so; Try again loads both again.
  const failed = (list.isError && !list.isFetching) || (cats.isError && !cats.isFetching);
  // undefined: no form; 'new': the add form; a number: editing that item.
  const [form, setForm] = useState<'new' | number | undefined>(undefined);
  const [confirming, setConfirming] = useState<number | undefined>(undefined);
  const [saving, setSaving] = useState(false);
  const notice = useNotice();
  const { error: showError, status: showStatus, clear } = notice;
  const title = useRef<HTMLHeadingElement>(null);
  const write = useApiMutation<unknown, ApiRequest>((request) => request);

  // If opening the app added entries, every ledger read loads again (the first loads may have run before).
  useEffect(() => {
    void addDueOnce().then((added) => {
      if (added > 0) void refreshLedger(client);
    });
  }, [client]);

  const run = async (request: ApiRequest, done: string) => {
    if (saving) return false;
    setSaving(true);
    try {
      try {
        await write.mutateAsync(request);
      } catch (cause) {
        showError(cause, 'Could not save the fixed cost');
        return false;
      }
      // The change is saved now, even if what follows fails: a retry must not add the item twice.
      // Saving may make an item due (a new one, or one started again): add it now, not at the next open.
      try {
        await write.mutateAsync({ path: `${fixedCostsPath}/generate` });
        showStatus(done);
      } catch {
        showError(
          `${done}. Could not add its entries yet; they are added the next time the app opens`,
        );
      }
      await refreshLedger(client);
      return true;
    } finally {
      setSaving(false);
    }
  };

  // A form that closes gives the focus back to the section title, so it does not drop to the page.
  const closeForm = () => {
    setForm(undefined);
    requestAnimationFrame(() => title.current?.focus());
  };

  // Only this month's data: while another month loads, or after its load failed, the old month is not shown under
  // the new month's name.
  const shown = data?.month === month ? data : undefined;
  return (
    <section aria-labelledby="fixed-costs-title" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="fixed-costs-title" ref={title} tabIndex={-1} className="outline-none">
          Fixed costs
        </h2>
        {/* An open form or amount belongs to the month shown and would lose what is typed: close it first. */}
        <MonthStepper
          label="Fixed costs"
          month={month}
          disabled={saving || form !== undefined || confirming !== undefined}
          onChange={goMonth}
        />
      </div>
      <Notice id="fixed-costs-notice" notice={notice.notice} />
      {failed ? (
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-body-sm text-muted-foreground">Could not load the fixed costs.</p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label="Retry loading fixed costs"
            onClick={() => {
              title.current?.focus();
              if (list.isError) void list.refetch();
              if (cats.isError) void cats.refetch();
            }}
          >
            Try again
          </Button>
        </div>
      ) : null}
      {shown === undefined ? (
        failed ? null : (
          <p className="text-body-sm text-muted-foreground">Loading fixed costs</p>
        )
      ) : (
        <Card>
          <CardHeader>
            <CardTitle asHeading="h3">Spending in {monthLabel(month)}</CardTitle>
            <CardDescription>
              <span className="tabular-nums">Fixed costs {formatWon(shown.totals.fixed)}</span>
              {' · '}
              <span className="tabular-nums">Other spending {formatWon(shown.totals.other)}</span>
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {shown.fixedCosts.length === 0 ? (
              <p className="text-body-sm text-muted-foreground">There are no fixed costs yet.</p>
            ) : (
              <ul aria-label="Fixed costs" className="flex flex-col divide-y">
                {shown.fixedCosts.map((item) => (
                  <li key={item.id} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0">
                    {form === item.id ? (
                      <FixedCostForm
                        item={item}
                        categories={categories}
                        saving={saving}
                        onCancel={closeForm}
                        onSave={async (body) => {
                          const saved = await run(
                            { path: `${fixedCostsPath}/${item.id}`, method: 'PATCH', body },
                            `${body.name} updated. It applies to entries added from now on`,
                          );
                          if (saved) closeForm();
                        }}
                        onInvalid={(message) => showError(message)}
                      />
                    ) : (
                      <FixedCostRow
                        item={item}
                        disabled={saving}
                        confirming={confirming === item.id}
                        onEdit={() => {
                          clear();
                          setConfirming(undefined);
                          setForm(item.id);
                        }}
                        onToggle={() =>
                          void run(
                            {
                              path: `${fixedCostsPath}/${item.id}`,
                              method: 'PATCH',
                              body: { active: !item.active },
                            },
                            item.active
                              ? `${item.name} stopped`
                              : `${item.name} started again from this month`,
                          )
                        }
                        onConfirmOpen={() => {
                          clear();
                          setForm(undefined);
                          setConfirming(item.id);
                        }}
                        onConfirmCancel={() => setConfirming(undefined)}
                        onConfirm={async (amount) => {
                          const saved = await run(
                            {
                              path: `${fixedCostsPath}/${item.id}/months/${shown.month}`,
                              method: 'PUT',
                              body: { amount },
                            },
                            `${item.name} confirmed at ${formatWon(amount)}`,
                          );
                          if (saved) setConfirming(undefined);
                        }}
                        onInvalid={(message) => showError(message)}
                      />
                    )}
                  </li>
                ))}
              </ul>
            )}
            {form === 'new' ? (
              <FixedCostForm
                categories={categories}
                saving={saving}
                onCancel={closeForm}
                onSave={async (body) => {
                  const saved = await run({ path: fixedCostsPath, body }, `${body.name} added`);
                  if (saved) closeForm();
                }}
                onInvalid={(message) => showError(message)}
              />
            ) : (
              <div>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    clear();
                    setConfirming(undefined);
                    setForm('new');
                  }}
                >
                  Add fixed cost
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </section>
  );
}
