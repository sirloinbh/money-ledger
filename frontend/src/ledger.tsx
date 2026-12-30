import { useSearchParams } from 'react-router';

import { BudgetBanner } from './budget-banner';
import { BudgetProgress } from './budget-progress';
import { CardDeductionEstimate } from './card-deduction';
import { CategoryManager } from './categories';
import { RuleManager, UncategorizedEntries } from './classification';
import { SegmentedControl } from './components/ui/segmented-control';
import { EntryManager } from './entries';
import { FixedCostManager } from './fixed-costs';
import type { Health } from './health';
import { type LedgerTab, ledgerTabs, readLedgerTab } from './ledger-tabs';
import { LoanManager } from './loans';
import { MonthlySummary } from './monthly-summary';
import { MonthlyTrend } from './monthly-trend';
import { Page } from './page';
import { Payslips } from './payslips';
import { RecurringSuggestions } from './recurring-suggestions';
import { SavingsManager } from './savings';
import { GovernmentSupport } from './support';
import { YearEndSettlement } from './year-end';

/**
 * #213 Every section loads through the shared query layer under `ledgerKey`: a change in one section reloads the
 * others, so the page passes nothing down. #387 Only the open tab is mounted, so a hidden section loads nothing.
 */
export function LedgerPage({ health }: { health: Health }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = readLedgerTab(searchParams);
  const choose = (next: LedgerTab) =>
    setSearchParams(
      (prev) => {
        const params = new URLSearchParams(prev);
        if (next === 'overview') params.delete('tab');
        else params.set('tab', next);
        return params;
      },
      { replace: true },
    );
  return (
    <Page title="Ledger" health={health}>
      <BudgetBanner />
      <SegmentedControl
        label="Ledger tab"
        options={ledgerTabs}
        value={tab}
        onValueChange={choose}
      />
      <div className="flex flex-col gap-10">
        {tab === 'overview' ? (
          <>
            <MonthlySummary />
            <BudgetProgress />
            <MonthlyTrend />
          </>
        ) : tab === 'entries' ? (
          <>
            <EntryManager />
            <UncategorizedEntries />
          </>
        ) : tab === 'fixed-costs' ? (
          <>
            <FixedCostManager />
            <LoanManager />
            <SavingsManager />
            <RecurringSuggestions />
          </>
        ) : tab === 'tax' ? (
          <>
            <Payslips />
            <CardDeductionEstimate />
            <YearEndSettlement />
            <GovernmentSupport />
          </>
        ) : (
          <>
            <CategoryManager />
            <RuleManager />
          </>
        )}
      </div>
    </Page>
  );
}
