import { Link } from 'react-router';

import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from './components/table/table';
import { Button } from './components/ui/button';
import { formatWon } from './format';
import { type PeriodRow, sumRows } from './period-data';

// #359 The table of day or week totals used by the Week and 12 weeks pages (data: period-data.ts).

/** One row per period with a link on its name; the last row is the total. */
export function PeriodTable({
  caption,
  firstHeading,
  rows,
  rowName,
  rowLink,
  loading,
}: {
  caption: string;
  firstHeading: string;
  rows: PeriodRow[];
  rowName: (row: PeriodRow) => string;
  rowLink: (row: PeriodRow) => string;
  loading: boolean;
}) {
  const total = sumRows(rows);
  return (
    <div aria-busy={loading || undefined} className={loading ? 'opacity-60' : undefined}>
      <Table label={caption} className="whitespace-nowrap">
        <TableCaption className="sr-only">{caption}</TableCaption>
        <TableHeader>
          <TableRow>
            <TableHead scope="col">{firstHeading}</TableHead>
            <TableHead scope="col" numeric>
              Income (KRW)
            </TableHead>
            <TableHead scope="col" numeric>
              Expense (KRW)
            </TableHead>
            <TableHead scope="col" numeric>
              Balance (KRW)
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.start}>
              <TableHead scope="row">
                <Link className="underline underline-offset-2" to={rowLink(row)}>
                  {rowName(row)}
                </Link>
              </TableHead>
              <TableCell numeric>{formatWon(row.income)}</TableCell>
              <TableCell numeric>{formatWon(row.expense)}</TableCell>
              <TableCell numeric>{formatWon(row.balance)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
        <tfoot>
          <TableRow>
            <TableHead scope="row">Total</TableHead>
            <TableCell numeric>{formatWon(total.income)}</TableCell>
            <TableCell numeric>{formatWon(total.expense)}</TableCell>
            <TableCell numeric>{formatWon(total.balance)}</TableCell>
          </TableRow>
        </tfoot>
      </Table>
    </div>
  );
}

export function PeriodFailure({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <p role="alert" className="text-body-sm text-destructive">
        Could not load the totals.
      </p>
      <Button type="button" variant="outline" size="sm" onClick={onRetry}>
        Try again
      </Button>
    </div>
  );
}
