import type { ReactNode } from 'react';
import { Link } from 'react-router';

import { writeFilters } from './entry-filters-state';

// #589 A category's name next to an amount spent opens the entries behind that amount.

type Period = { from: string; to: string };

/**
 * The entry list with one category's expenses of a period; null is Uncategorized. `month` keeps the other ledger tabs
 * on the month the reader came from.
 */
function categoryEntriesPath(categoryId: number | null, { from, to }: Period) {
  const params = writeFilters(
    {
      from,
      to,
      // A category has one kind already; uncategorized entries can be income too, which the amount leaves out.
      kind: categoryId === null ? 'expense' : '',
      category: categoryId === null ? 'none' : String(categoryId),
      q: '',
      page: 1,
    },
    new URLSearchParams({ tab: 'entries', month: from.slice(0, 7) }),
  );
  return `/ledger?${params.toString()}`;
}

export function CategoryEntriesLink({
  categoryId,
  period,
  children,
}: {
  categoryId: number | null;
  period: Period;
  children: ReactNode;
}) {
  return (
    <Link
      to={categoryEntriesPath(categoryId, period)}
      className="rounded-sm underline underline-offset-4 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
    >
      {children}
    </Link>
  );
}
