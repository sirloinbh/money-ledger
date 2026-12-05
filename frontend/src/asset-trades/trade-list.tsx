import { type RefObject } from 'react';

import { Button } from '../components/ui/button';
import { ConfirmDialog } from '../components/ui/confirm-dialog';
import { EmptyState } from '../components/ui/empty-state';
import { formatDecimal, formatWon } from '../format';
import { priceText, sideLabels, signedWon, Trade } from './model';

export function TradeList({
  assetName,
  trades,
  onEdit,
  onDelete,
  afterDelete,
}: {
  assetName: string;
  trades: Trade[] | undefined;
  onEdit: (trade: Trade) => void;
  onDelete: (trade: Trade) => Promise<void>;
  afterDelete: RefObject<HTMLElement | null>;
}) {
  return trades === undefined ? null : trades.length === 0 ? (
    <EmptyState title="No trades recorded yet." headingLevel="h3" />
  ) : (
    <ul aria-label={`${assetName} trade list`} className="flex flex-col divide-y">
      {trades.map((trade) => {
        const label = `${trade.tradedOn} ${sideLabels[trade.side]} ${formatDecimal(trade.quantity)} × ${priceText(trade.price, trade.currency)}`;
        const costs = trade.feeKrw + trade.taxKrw;
        return (
          <li key={trade.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <div className="flex min-w-0 flex-col gap-1 text-body-sm">
              <span className="break-words">
                {trade.tradedOn} · {sideLabels[trade.side]} · {formatDecimal(trade.quantity)} ×{' '}
                {priceText(trade.price, trade.currency)}
                {trade.fxRate === null ? '' : ` · rate ${formatDecimal(trade.fxRate)}`}
                {trade.memo ? ` · ${trade.memo}` : ''}
              </span>
              <span className="text-muted-foreground">
                {formatWon(trade.amountKrw)}
                {costs > 0 ? ` · costs ${formatWon(costs)}` : ''}
                {` · holding ${formatDecimal(trade.quantityAfter)}`}
                {trade.realizedKrw === null
                  ? ''
                  : ` · realized P/L ${signedWon(trade.realizedKrw)}`}
              </span>
            </div>
            <span className="flex items-center gap-1">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-label={`Edit ${label}`}
                onClick={() => onEdit(trade)}
              >
                Edit
              </Button>
              <ConfirmDialog
                title="Delete this trade?"
                description={`${label}. Deleting it recalculates the quantity held and the P/L.`}
                confirmLabel="Delete"
                onConfirm={() => onDelete(trade)}
                returnFocusRef={afterDelete}
                onOpenChange={(open) => {
                  if (open) afterDelete.current = null;
                }}
                trigger={
                  <Button type="button" variant="ghost" size="sm" aria-label={`Delete ${label}`}>
                    Delete
                  </Button>
                }
              />
            </span>
          </li>
        );
      })}
    </ul>
  );
}
