import { RATE_PATTERN } from '../../../shared/contract';
import { withoutThousands, wonFromDigits } from '../format';

// #390 Installment savings. Each month an account adds one deposit on its day as a transfer entry (not spending) and
// raises its cash asset. A month after the last deposit it pays the interest once, as interest income, and is
// finished. The server adds what is due when the app opens (the same call as the fixed costs) and works out the
// interest; this section registers the accounts and shows where each one stands.

export type InterestType = 'simple' | 'compound';
export type Account = {
  id: number;
  name: string;
  monthlyAmount: number;
  depositDay: number;
  startMonth: string;
  termMonths: number;
  annualRate: string;
  interestType: InterestType;
  assetId: number | null;
  assetName: string | null;
  depositsMade: number;
  deposited: number;
  expectedInterest: number;
  maturityDate: string;
  nextDeposit: string | null;
  finished: boolean;
  interestPaid: number | null;
  goals: { id: number; name: string }[];
};

export const savingsPath = '/api/ledger/savings';
export const interestLabels: Record<InterestType, string> = {
  simple: 'Simple',
  compound: 'Compound',
};

export const parseWon = (text: string) => wonFromDigits(withoutThousands(text));
export const ratePattern = RATE_PATTERN;

export type SaveBody = {
  name: string;
  depositDay: number;
  monthlyAmount?: number;
  startMonth?: string;
  termMonths?: number;
  annualRate?: string;
  interestType?: InterestType;
  assetId?: number;
};

export type SavingsDraft = {
  name: string;
  monthlyAmount: string;
  depositDay: string;
  startMonth: string;
  termMonths: string;
  annualRate: string;
  interestType: InterestType;
  assetId: string;
};
