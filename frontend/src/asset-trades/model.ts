import {
  FOREIGN_AMOUNT_PATTERN,
  FX_RATE_PATTERN,
  MAX_WON_TEXT,
  QUANTITY_PATTERN,
  WON_DIGITS_PATTERN,
} from '../../../shared/contract';
import {
  formatDecimal,
  formatUsd,
  formatWon,
  realDate,
  withoutThousands as digits,
  wonFromDigits,
} from '../format';
import { serviceToday } from '../lib/format';

// #46 Buy and sell records of a stock or other asset. The server works out the held quantity, the
// moving-average price and the realized profit (decisions 2026-11-08): buy fees go into the cost, sell fees
// and taxes come off the profit, a USD asset averages in dollars and realizes in won with the entered rate.
// #47 A new USD trade starts with the newest stored USD rate in its rate field (decision 2026-11-10).

export type Side = 'buy' | 'sell';
export type Currency = 'KRW' | 'USD';
export type Trade = {
  id: number;
  side: Side;
  tradedOn: string;
  quantity: string;
  currency: Currency;
  price: string;
  fxRate: string | null;
  amountKrw: number;
  feeKrw: number;
  taxKrw: number;
  memo: string;
  quantityAfter: string;
  realizedKrw: number | null;
};
export type Position = {
  quantity: string | null;
  averagePrice: string | null;
  costKrw: number;
  realizedKrw: number;
};
/** GET /api/portfolio/assets/:id/trades */
export type TradesAnswer = { trades: Trade[]; position: Position };
export type Draft = {
  side: Side;
  tradedOn: string;
  quantity: string;
  price: string;
  fxRate: string;
  fee: string;
  tax: string;
  memo: string;
};
export type Field = 'tradedOn' | 'quantity' | 'price' | 'fxRate' | 'fee' | 'tax';

export const emptyDraft = (): Draft => ({
  side: 'buy',
  tradedOn: serviceToday(),
  quantity: '',
  price: '',
  fxRate: '',
  fee: '0',
  tax: '0',
  memo: '',
});

export const sideLabels: Record<Side, string> = { buy: 'Buy', sell: 'Sell' };

export const signedWon = (amount: number) =>
  amount > 0 ? `+${formatWon(amount)}` : amount < 0 ? `-${formatWon(-amount)}` : formatWon(0);
export const priceText = (price: string, currency: Currency) =>
  currency === 'USD' ? formatUsd(price) : `₩${formatDecimal(price)}`;

/** The request body, or the field and message that is wrong (the server checks again). */
export function toBody(
  draft: Draft,
  currency: Currency,
): { body: object } | { field: Field; message: string } {
  if (!realDate(draft.tradedOn)) {
    return { field: 'tradedOn', message: 'Enter a trade date between 1900 and 2100' };
  }
  if (draft.tradedOn > serviceToday()) {
    return { field: 'tradedOn', message: 'Trades dated after today cannot be recorded' };
  }
  const quantity = digits(draft.quantity);
  if (!QUANTITY_PATTERN.test(quantity) || !/[1-9]/.test(quantity)) {
    return { field: 'quantity', message: 'Enter a quantity above 0 with up to 8 decimal places' };
  }
  const price = digits(draft.price);
  const pricePattern = currency === 'KRW' ? WON_DIGITS_PATTERN : FOREIGN_AMOUNT_PATTERN;
  if (!pricePattern.test(price) || !/[1-9]/.test(price)) {
    return {
      field: 'price',
      message:
        currency === 'KRW'
          ? 'Enter a unit price above 0 as a whole number of won'
          : 'Enter a unit price above 0 with up to 4 decimal places',
    };
  }
  let fxRate: string | null = null;
  if (currency === 'USD') {
    fxRate = digits(draft.fxRate);
    if (!FX_RATE_PATTERN.test(fxRate) || !/[1-9]/.test(fxRate)) {
      return {
        field: 'fxRate',
        message: "Enter that day's exchange rate (won per dollar) with up to 4 decimal places",
      };
    }
  }
  const wonOf = (text: string) => {
    const plain = digits(text) || '0';
    return wonFromDigits(plain);
  };
  const feeKrw = wonOf(draft.fee);
  if (feeKrw === undefined)
    return {
      field: 'fee',
      message: `Enter the fee as a whole number of won, from 0 to ${MAX_WON_TEXT}`,
    };
  const taxKrw = wonOf(draft.tax);
  if (taxKrw === undefined)
    return {
      field: 'tax',
      message: `Enter the tax as a whole number of won, from 0 to ${MAX_WON_TEXT}`,
    };
  return {
    body: {
      side: draft.side,
      tradedOn: draft.tradedOn,
      quantity,
      price,
      fxRate,
      feeKrw,
      taxKrw,
      memo: draft.memo,
    },
  };
}
