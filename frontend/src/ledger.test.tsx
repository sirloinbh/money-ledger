import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { expect, test, vi } from 'vitest';

import type { Health } from './health';
import { LedgerPage } from './ledger';
import { readLedgerTab } from './ledger-tabs';

// Each section is a stub: this test is about which sections the open tab mounts.
vi.mock('./monthly-summary', () => ({ MonthlySummary: () => <p>section monthly-summary</p> }));
vi.mock('./budget-banner', () => ({ BudgetBanner: () => <p>budget banner</p> }));
vi.mock('./budget-progress', () => ({ BudgetProgress: () => <p>section budget-progress</p> }));
vi.mock('./monthly-trend', () => ({ MonthlyTrend: () => <p>section monthly-trend</p> }));
vi.mock('./entries', () => ({ EntryManager: () => <p>section entries</p> }));
vi.mock('./classification', () => ({
  UncategorizedEntries: () => <p>section uncategorized</p>,
  RuleManager: () => <p>section rules</p>,
}));
vi.mock('./fixed-costs', () => ({ FixedCostManager: () => <p>section fixed-costs</p> }));
vi.mock('./loans', () => ({ LoanManager: () => <p>section loans</p> }));
vi.mock('./savings', () => ({ SavingsManager: () => <p>section savings</p> }));
vi.mock('./recurring-suggestions', () => ({
  RecurringSuggestions: () => <p>section recurring</p>,
}));
vi.mock('./card-deduction', () => ({ CardDeductionEstimate: () => <p>section card-deduction</p> }));
vi.mock('./payslips', () => ({ Payslips: () => <p>section payslips</p> }));
vi.mock('./year-end', () => ({ YearEndSettlement: () => <p>section year-end</p> }));
vi.mock('./support', () => ({ GovernmentSupport: () => <p>section support</p> }));
vi.mock('./categories', () => ({ CategoryManager: () => <p>section categories</p> }));

const health: Health = { state: 'ok', today: '2026-11-29' };

function Where() {
  const location = useLocation();
  return <output aria-label="where">{location.pathname + location.search}</output>;
}

const show = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <LedgerPage health={health} />
      <Where />
    </MemoryRouter>,
  );

const sections = () =>
  screen
    .queryAllByText(/^section /)
    .map((node) => node.textContent?.replace('section ', ''))
    .sort();

test.each([
  ['/ledger', ['budget-progress', 'monthly-summary', 'monthly-trend']],
  ['/ledger?tab=entries', ['entries', 'uncategorized']],
  ['/ledger?tab=fixed-costs', ['fixed-costs', 'loans', 'recurring', 'savings']],
  ['/ledger?tab=tax', ['card-deduction', 'payslips', 'support', 'year-end']],
  ['/ledger?tab=categories', ['categories', 'rules']],
  ['/ledger?tab=nonsense', ['budget-progress', 'monthly-summary', 'monthly-trend']],
])('%s mounts only its own sections', (path, expected) => {
  show(path);
  expect(sections()).toEqual(expected);
  expect(screen.getByText('budget banner')).toBeInTheDocument();
});

test('every section is in exactly one tab', () => {
  const seen: string[] = [];
  for (const tab of ['overview', 'entries', 'fixed-costs', 'tax', 'categories']) {
    const { unmount } = show(`/ledger?tab=${tab}`);
    seen.push(...sections());
    unmount();
  }
  expect(seen).toHaveLength(15);
  expect(new Set(seen).size).toBe(15);
});

test('choosing a tab writes it to the address and Overview clears it', () => {
  show('/ledger?month=2026-10');
  fireEvent.click(screen.getByRole('radio', { name: 'Fixed costs' }));
  expect(screen.getByLabelText('where')).toHaveTextContent('/ledger?month=2026-10&tab=fixed-costs');
  expect(sections()).toEqual(['fixed-costs', 'loans', 'recurring', 'savings']);
  fireEvent.click(screen.getByRole('radio', { name: 'Overview' }));
  expect(screen.getByLabelText('where')).toHaveTextContent('/ledger?month=2026-10');
  expect(screen.getByLabelText('where')).not.toHaveTextContent('tab=');
});

test('readLedgerTab falls back to Overview', () => {
  expect(readLedgerTab(new URLSearchParams('tab=tax'))).toBe('tax');
  expect(readLedgerTab(new URLSearchParams('tab=x'))).toBe('overview');
  expect(readLedgerTab(new URLSearchParams(''))).toBe('overview');
});
