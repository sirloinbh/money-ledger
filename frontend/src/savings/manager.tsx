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
import { useFormFocus } from '../use-form-focus';
import { SavingsForm } from './form';
import { Account, savingsPath } from './model';
import { SavingsRow } from './row';

export function SavingsManager() {
  const client = useQueryClient();
  const list = useQuery<{ savings: Account[] }, RequestError>({
    queryKey: ledgerKeys.savings(),
    queryFn: async ({ signal }) => {
      await addDueOnce();
      return requestJson<{ savings: Account[] }>(savingsPath, { signal });
    },
  });
  const assets = useApiQuery<AssetsAnswer>(portfolioKeys.assets(), assetsPath);
  const cash = (assets.data?.assets ?? []).filter(
    (asset) => asset.type === 'cash' && asset.currency === 'KRW' && asset.valueKrw !== null,
  );
  // undefined: no form; 'new': the add form; a number: editing that account.
  const [form, setForm] = useState<'new' | number | undefined>(undefined);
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
        showError(cause, 'Could not save the savings account');
        return false;
      }
      showStatus(done);
      // Deposits change entries and the cash asset, so every ledger and portfolio read loads again.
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
    focusOpener(`savings-${form}-open`);
  };

  const accounts = list.data?.savings;
  const failed = list.isError && !list.isFetching;
  return (
    <section aria-labelledby="savings-title" className="flex flex-col gap-4">
      <h2 id="savings-title" ref={title} tabIndex={-1} className="outline-none">
        Installment savings
      </h2>
      <Notice id="savings-notice" notice={notice.notice} />
      {failed ? (
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-body-sm text-muted-foreground">Could not load the savings accounts.</p>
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
      {accounts === undefined ? (
        failed ? null : (
          <p className="text-body-sm text-muted-foreground">Loading savings</p>
        )
      ) : (
        <Card>
          <CardHeader>
            <CardTitle asHeading="h3">Monthly deposits</CardTitle>
            <CardDescription>
              Each deposit is a transfer, not spending, and raises its cash asset. The interest is
              paid once at maturity.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {accounts.length === 0 ? (
              <p className="text-body-sm text-muted-foreground">
                There are no savings accounts yet.
              </p>
            ) : (
              <ul aria-label="Installment savings" className="flex flex-col divide-y">
                {accounts.map((account) => (
                  <li key={account.id} className="flex flex-col gap-3 py-3 first:pt-0 last:pb-0">
                    {form === account.id ? (
                      <SavingsForm
                        account={account}
                        cash={cash}
                        saving={saving}
                        onCancel={closeForm}
                        onInvalid={(message) => showError(message)}
                        onSave={async (body) => {
                          const saved = await run(
                            {
                              path: `${savingsPath}/${account.id}`,
                              method: 'PATCH',
                              body: { name: body.name, depositDay: body.depositDay },
                            },
                            `${account.name} updated. The day applies to deposits added from now on`,
                          );
                          if (saved) closeForm();
                        }}
                      />
                    ) : (
                      <SavingsRow
                        account={account}
                        disabled={saving}
                        titleRef={title}
                        onEdit={() => {
                          clear();
                          setForm(account.id);
                        }}
                        onDelete={() =>
                          run(
                            { path: `${savingsPath}/${account.id}`, method: 'DELETE' },
                            `${account.name} removed`,
                          )
                        }
                      />
                    )}
                  </li>
                ))}
              </ul>
            )}
            {form === 'new' ? (
              <SavingsForm
                cash={cash}
                saving={saving}
                onCancel={closeForm}
                onInvalid={(message) => showError(message)}
                onSave={async (body) => {
                  const saved = await run({ path: savingsPath, body }, `${body.name} added`);
                  if (saved) closeForm();
                }}
              />
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  id="savings-new-open"
                  type="button"
                  variant="outline"
                  aria-disabled={saving || undefined}
                  onClick={() => {
                    if (saving) return;
                    clear();
                    setForm('new');
                  }}
                >
                  Add savings account
                </Button>
                {cash.length === 0 && assets.data !== undefined ? (
                  <p className="text-body-sm text-muted-foreground">
                    Add a cash asset in won on the Portfolio page first.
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
