import { formatDecimal, formatWon } from '../format';
import { Currency, Position, priceText, signedWon } from './model';

export function PositionSummary({
  position,
  currency,
}: {
  position: Position;
  currency: Currency;
}) {
  return (
    <dl className="grid grid-cols-2 gap-2 text-body-sm sm:grid-cols-4">
      {[
        ['Quantity held', position.quantity === null ? '0' : formatDecimal(position.quantity)],
        [
          // USD: in dollars without the won fees, which have no dollar rate of their own; the won
          // cost below includes them (decision 3).
          currency === 'USD' ? 'Average unit price (excl. fees)' : 'Average unit price',
          position.averagePrice === null ? '-' : priceText(position.averagePrice, currency),
        ],
        ['Cost in KRW', formatWon(position.costKrw)],
        ['Realized P/L', signedWon(position.realizedKrw)],
      ].map(([label, value]) => (
        <div key={label} className="flex flex-col">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="font-medium break-words tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
