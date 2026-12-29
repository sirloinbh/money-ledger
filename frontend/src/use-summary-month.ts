import { useSearchParams } from 'react-router';

import { serviceToday } from './lib/format';
import { readSummaryMonth } from './summary-month';

/**
 * The month in the address and the setter the month steppers use. This month is written as no `month` at all.
 * #588 Choosing a month is newer than the period the entry list had, so `from`, `to` and `page` go and the Entries tab
 * opens on the chosen month; the other list filters stay.
 */
export function useSummaryMonth() {
  const [searchParams, setSearchParams] = useSearchParams();
  const today = serviceToday();
  const goMonth = (next: string) =>
    setSearchParams((prev) => {
      const params = new URLSearchParams(prev);
      for (const key of ['from', 'to', 'page']) params.delete(key);
      if (next === today.slice(0, 7)) params.delete('month');
      else params.set('month', next);
      return params;
    });
  return { month: readSummaryMonth(searchParams, today), goMonth };
}
