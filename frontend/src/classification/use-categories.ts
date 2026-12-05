import { ledgerKeys, useLedgerList } from '../ledger-query';
import { Category } from './model';

/** The categories in use, for the <select>s; they reload with every ledger change (`ledgerKey`, #213). */
export function useCategories(onError: (cause: unknown, fallback?: string) => void) {
  const { data } = useLedgerList<{ categories: Category[] }>(
    ledgerKeys.categories('visible'),
    '/api/ledger/categories?visible=true',
    onError,
    'Could not load the categories',
  );
  return data?.categories ?? [];
}
