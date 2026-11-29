export const ledgerTabs = [
  { value: 'overview', label: 'Overview' },
  { value: 'entries', label: 'Entries' },
  { value: 'fixed-costs', label: 'Fixed costs' },
  { value: 'tax', label: 'Tax' },
  { value: 'categories', label: 'Categories and rules' },
] as const;
export type LedgerTab = (typeof ledgerTabs)[number]['value'];

/** #387 The tab in `?tab=`; a missing or unknown value is Overview. */
export function readLedgerTab(params: URLSearchParams): LedgerTab {
  const asked = params.get('tab');
  const found = ledgerTabs.find((tab) => tab.value === asked);
  return found ? found.value : 'overview';
}
