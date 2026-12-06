import { categoryLabel } from './category-label';
import { Badge } from './components/ui/badge';
import { Button } from './components/ui/button';
import { EmptyState } from './components/ui/empty-state';
import { SkeletonList } from './components/ui/skeleton';
import { kindLabel } from './entry-filters-state';
import { type Entry, entryLabel, groupByDay, pageSize, paymentMethodLabel } from './entry-model';
import { formatWon } from './format';
import { cn } from './lib/utils';
import { ReceiptPhotos } from './receipt-photos';

// #190 The entry list with its pages, its load failure, and each row's edit and delete.
// #455 Rows are grouped by day under a sticky header with the day's totals; a delete is undone from a toast.

export function EntryList({
  entries,
  loading,
  total,
  failed,
  onRetry,
  page,
  onPage,
  onEdit,
  onDelete,
  onClearFilters,
}: {
  entries: Entry[] | undefined;
  /** The list shown is for the previous filters while the new one loads. */
  loading: boolean;
  total: number;
  failed: boolean;
  onRetry: () => void;
  page: number;
  onPage: (page: number) => void;
  onEdit: (entry: Entry) => void;
  /** Starts the delete; the caller offers Undo. */
  onDelete: (entry: Entry) => void;
  /** Set when filters narrow the list: the empty state then offers to clear them. */
  onClearFilters?: (() => void) | undefined;
}) {
  // Shown above the previous list, which stays with its page buttons so focus is not lost.
  const failure = failed ? (
    <div className="flex flex-wrap items-center gap-2">
      <p className="text-body-sm text-muted-foreground">Could not load the entries.</p>
      <Button type="button" variant="outline" size="sm" onClick={onRetry}>
        Try again
      </Button>
    </div>
  ) : null;
  if (entries === undefined) {
    if (failure) return failure;
    return (
      <div aria-busy="true" className="flex flex-col gap-3">
        <p className="sr-only">Loading entries</p>
        <SkeletonList rows={6} />
      </div>
    );
  }
  const pages = Math.max(1, Math.ceil(total / pageSize));
  // aria-disabled, not disabled: a button that becomes unavailable on the last page keeps the focus.
  const pageButton = (label: string, target: number, available: boolean) => (
    <Button
      type="button"
      variant="outline"
      size="sm"
      aria-disabled={!available || undefined}
      className="aria-disabled:pointer-events-none aria-disabled:opacity-50"
      onClick={() => {
        if (available) onPage(target);
      }}
    >
      {label}
    </Button>
  );
  const pager =
    pages > 1 || page > 1 ? (
      <nav aria-label="Entry pages" className="flex items-center justify-center gap-3">
        {pageButton('Previous page', Math.min(page - 1, pages), page > 1)}
        <span className="text-body-sm tabular-nums">
          Page {page} of {pages}
        </span>
        {pageButton('Next page', page + 1, page < pages)}
      </nav>
    ) : null;
  // After a failed load the previous list is not "loading" any more: the failure says what happened.
  const pending = loading && !failed;
  const status = failed ? null : (
    <p className="text-body-sm text-muted-foreground">
      {loading ? 'Loading…' : `${total} ${total === 1 ? 'entry' : 'entries'}`}
    </p>
  );
  if (entries.length === 0) {
    return (
      <div aria-busy={pending || undefined} className="flex flex-col gap-3">
        {failure}
        {pending ? status : null}
        {total > 0 ? (
          <p className="text-body-sm text-muted-foreground">There are no entries on this page.</p>
        ) : (
          <EmptyState
            headingLevel="h3"
            title={onClearFilters ? 'No entries match the filters.' : 'No entries yet'}
            description={
              onClearFilters
                ? 'Try another period or category, or clear the filters.'
                : 'Entries you add show up here.'
            }
            action={
              onClearFilters ? (
                <Button type="button" variant="outline" onClick={onClearFilters}>
                  Clear filters
                </Button>
              ) : undefined
            }
          />
        )}
        {pager}
      </div>
    );
  }
  return (
    <div aria-busy={pending || undefined} className="flex flex-col gap-3">
      {failure}
      {status}
      <ul
        aria-label="Entry list"
        className={cn('flex flex-col divide-y rounded-xl border', loading && 'opacity-60')}
      >
        {groupByDay(entries).flatMap((group) => [
          <li
            key={`day-${group.date}`}
            role="presentation"
            className="sticky top-[calc(3.5rem+env(safe-area-inset-top))] z-[1] flex items-baseline justify-between gap-2 bg-muted px-4 py-2 first:rounded-t-xl"
          >
            <h3 className="text-body-sm font-semibold">{group.date}</h3>
            <span className="flex gap-3 text-body-sm text-muted-foreground tabular-nums">
              {group.income > 0 ? <span>Income +{formatWon(group.income)}</span> : null}
              {group.expense > 0 ? <span>Expense -{formatWon(group.expense)}</span> : null}
            </span>
          </li>,
          ...group.entries.map((entry) => (
            <li
              key={entry.id}
              className="flex flex-wrap items-center justify-between gap-2 px-4 py-3"
            >
              <div className="flex min-w-0 flex-col gap-1">
                <span className="flex items-center gap-2 text-body-sm text-muted-foreground">
                  <Badge variant={entry.kind === 'income' ? 'success' : 'secondary'}>
                    {entry.kind === 'transfer' ? 'Transfer' : kindLabel[entry.kind]}
                  </Badge>
                  {entry.kind === 'transfer'
                    ? 'Savings deposit'
                    : entry.splits?.length
                      ? 'Split'
                      : entry.categoryName
                        ? categoryLabel(entry.categoryName)
                        : 'Uncategorized'}
                  {entry.paymentMethod ? ` · ${paymentMethodLabel[entry.paymentMethod]}` : ''}
                </span>
                {entry.splits?.length ? (
                  <span className="text-body-sm text-muted-foreground">
                    {entry.splits
                      .map(
                        (part) => `${categoryLabel(part.categoryName)} ${formatWon(part.amount)}`,
                      )
                      .join(' · ')}
                  </span>
                ) : null}
                {entry.merchant || entry.memo ? (
                  <span className="break-words">
                    {[entry.merchant, entry.memo].filter(Boolean).join(' · ')}
                  </span>
                ) : null}
              </div>
              <div className="flex items-center gap-2">
                <span className="font-medium tabular-nums">
                  {entry.kind === 'transfer' ? '' : entry.kind === 'income' ? '+' : '-'}
                  {formatWon(entry.amount)}
                </span>
                {entry.kind === 'transfer' ? null : (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label={`Edit ${entryLabel(entry)}`}
                    onClick={() => onEdit(entry)}
                  >
                    Edit
                  </Button>
                )}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  aria-label={`Delete ${entryLabel(entry)}`}
                  onClick={() => onDelete(entry)}
                >
                  Delete
                </Button>
              </div>
              <ReceiptPhotos entryId={entry.id} label={entryLabel(entry)} />
            </li>
          )),
        ])}
      </ul>
      {pager}
    </div>
  );
}
