import { useState } from 'react';
import { Link } from 'react-router';

import { type Budget, type Budgets, overspent, shownName } from './budget-model';
import { AlertBanner } from './components/ui/alert-banner';
import { Button } from './components/ui/button';
import { formatWon } from './format';
import { ledgerKeys, usePagedRead } from './ledger-query';
import { serviceToday } from './lib/format';
import { monthLabel } from './trend-series';

// #384 The budget alert of #299, in the app only (user decision 2026-11-29): the categories that reached or passed
// this month's budget, on the Dashboard and the Ledger page. The server decides which (`status`, #61). It is the
// current month even when the Ledger page shows another one. Nothing shows while loading, when the load fails (the
// Ledger page's budget section reports that) or when no budget is reached.

const sentence = (budget: Budget) =>
  budget.status === 'over'
    ? `${shownName(budget)} is ${formatWon(budget.over ?? 0)} over its budget (${budget.percent}%).`
    : `${shownName(budget)} has reached its budget (${budget.percent}%).`;

/** `linked` adds a button to the Ledger page, for the pages that do not show the budgets themselves. */
export function BudgetBanner({ linked = false }: { linked?: boolean }) {
  const [month] = useState(() => serviceToday().slice(0, 7));
  const { data } = usePagedRead<Budgets>(
    ledgerKeys.budgets(month),
    `/api/ledger/budgets?month=${month}`,
  );
  const flagged = data?.budgets.filter(overspent) ?? [];
  if (flagged.length === 0) return null;
  return (
    <AlertBanner
      action={
        linked ? (
          <Button asChild variant="outline" size="sm">
            <Link to={`/ledger?month=${month}`}>See the budgets</Link>
          </Button>
        ) : undefined
      }
    >
      {`${monthLabel(month)}: ${flagged.map(sentence).join(' ')}`}
    </AlertBanner>
  );
}
