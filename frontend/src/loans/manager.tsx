import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { assetsPath } from '../asset-model';
import { type AssetsAnswer } from '../assets';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import { Notice } from '../components/ui/notice';
import { addDueOnce } from '../fixed-costs-api';
import { ledgerKeys, refreshLedger } from '../ledger-query';
import { type RequestError, requestJson } from '../lib/api';
import { useCreateKey } from '../lib/create-key';
import { type ApiRequest, useApiMutation, useApiQuery } from '../lib/query';
import { useNotice } from '../lib/use-notice';
import { portfolioKeys } from '../portfolio-query';
import { refreshReads } from '../query-reads';
import { monthLabel } from '../trend-series';
import { useFormFocus } from '../use-form-focus';
import { LoanForm } from './form';
import { Loan, loansPath } from './model';
import { LoanRow } from './row';

export function LoanManager() {
  const client = useQueryClient();
  const list = useQuery<{ loans: Loan[] }, RequestError>({
    queryKey: ledgerKeys.loans(),
    queryFn: async ({ signal }) => {
      await addDueOnce();
      return requestJson<{ loans: Loan[] }>(loansPath, { signal });
    },
  });
  const assets = useApiQuery<AssetsAnswer>(portfolioKeys.assets(), assetsPath);
  const debts = (assets.data?.assets ?? []).filter(
    (asset) => asset.type === 'debt' && asset.currency === 'KRW' && asset.valueKrw !== null,
  );
  // undefined: no form; 'new': the add form; a number: editing that loan.
  const [form, setForm] = useState<'new' | number | undefined>(undefined);
  const [correcting, setCorrecting] = useState<number | undefined>(undefined);
  const [saving, setSaving] = useState(false);
  const { title, focusOpener } = useFormFocus();
  const notice = useNotice();
  const { error: showError, status: showStatus, clear } = notice;
  const key = useCreateKey();
  const write = useApiMutation<unknown, ApiRequest>(key.keyed, { onSuccess: key.done });

  const run = async (request: ApiRequest, done: string) => {
    if (saving) return false;
    setSaving(true);
    try {
      try {
        await write.mutateAsync(request);
      } catch (cause) {
        showError(cause, 'Could not save the loan');
        return false;
      }
      showStatus(done);
      // The loan changes entries and the debt asset, so every ledger and portfolio read loads again.
      await refreshLedger(client);
      await refreshReads(client, portfolioKeys.assets());
      await refreshReads(client, portfolioKeys.netWorthAll());
      return true;
    } finally {
      setSaving(false);
    }
  };

  const closeForm = () => {
    if (form === undefined) return;
    setForm(undefined);
    focusOpener(`loan-${form}-open`);
  };

  const closeCorrection = (id: number) => {
    setCorrecting(undefined);
    focusOpener(`loan-${id}-correct`);
  };

  const loans = list.data?.loans;
  const failed = list.isError && !list.isFetching;
  return (
    <section aria-labelledby="loans-title" className="flex flex-col gap-4">
      <h2 id="loans-title" ref={title} tabIndex={-1} className="outline-none">
        Loans
      </h2>
      <Notice id="loans-notice" notice={notice.notice} />
      {failed ? (
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-body-sm text-muted-foreground">Could not load the loans.</p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              title.current?.focus();
              void list.refetch();
            }}
          >
            Try again
          </Button>
        </div>
      ) : null}
      {loans === undefined ? (
        failed ? null : (
          <p className="text-body-sm text-muted-foreground">Loading loans</p>
        )
      ) : (
        <Card>
          <CardHeader>
            <CardTitle asHeading="h3">Loan schedule</CardTitle>
            <CardDescription>
              Interest is added as an expense on each payment day and the principal lowers the debt
              asset.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {loans.length === 0 ? (
              <p className="text-body-sm text-muted-foreground">There are no loans yet.</p>
            ) : (
              <ul aria-label="Loans" className="flex flex-col divide-y">
                {loans.map((loan) => (
                  <li key={loan.id} className="flex flex-col gap-3 py-3 first:pt-0 last:pb-0">
                    {form === loan.id ? (
                      <LoanForm
                        loan={loan}
                        debts={debts}
                        saving={saving}
                        onCancel={closeForm}
                        onInvalid={(message) => showError(message)}
                        onSave={async (body) => {
                          const saved = await run(
                            { path: `${loansPath}/${loan.id}`, method: 'PATCH', body },
                            `${loan.name} updated. It applies to months added from now on`,
                          );
                          if (saved) closeForm();
                        }}
                      />
                    ) : (
                      <LoanRow
                        loan={loan}
                        disabled={saving}
                        titleRef={title}
                        correcting={correcting === loan.id}
                        onEdit={() => {
                          clear();
                          setCorrecting(undefined);
                          setForm(loan.id);
                        }}
                        onCorrectOpen={() => {
                          clear();
                          setForm(undefined);
                          setCorrecting(loan.id);
                        }}
                        onCorrectCancel={() => closeCorrection(loan.id)}
                        onCorrect={async (month, interest, principal) => {
                          const saved = await run(
                            {
                              path: `${loansPath}/${loan.id}/months/${month}`,
                              method: 'PUT',
                              body: { interest, principal },
                            },
                            `${loan.name} ${monthLabel(month)} corrected`,
                          );
                          if (saved) closeCorrection(loan.id);
                        }}
                        onDelete={() =>
                          run(
                            { path: `${loansPath}/${loan.id}`, method: 'DELETE' },
                            `${loan.name} removed`,
                          )
                        }
                        onInvalid={(message) => showError(message)}
                      />
                    )}
                  </li>
                ))}
              </ul>
            )}
            {form === 'new' ? (
              <LoanForm
                debts={debts}
                saving={saving}
                onCancel={closeForm}
                onInvalid={(message) => showError(message)}
                onSave={async (body) => {
                  const saved = await run({ path: loansPath, body }, `${body.name} added`);
                  if (saved) closeForm();
                }}
              />
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  id="loan-new-open"
                  type="button"
                  variant="outline"
                  aria-disabled={saving || undefined}
                  onClick={() => {
                    if (saving) return;
                    clear();
                    setCorrecting(undefined);
                    setForm('new');
                  }}
                >
                  Add loan
                </Button>
                {debts.length === 0 && assets.data !== undefined ? (
                  <p className="text-body-sm text-muted-foreground">
                    Add a debt asset in won on the Portfolio page first.
                  </p>
                ) : null}
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </section>
  );
}
