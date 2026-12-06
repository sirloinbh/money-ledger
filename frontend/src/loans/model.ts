import { RATE_PATTERN } from '../../../shared/contract';
import { withoutThousands, wonFromDigits } from '../format';

// #389 Loans. A loan adds its interest as an expense entry on its payment day every month and lowers a debt asset by
// the principal part. The server adds the due months when the app opens (the same call as the fixed costs), and the
// amounts come from the server's numeric math. The user types the real amounts of the latest month when the bank
// differs; later months continue from that balance.

export type Repayment = 'equal_payment' | 'equal_principal' | 'interest_only';
type PaidMonth = {
  month: string;
  interest: number;
  principalPaid: number;
  balanceAfter: number;
  adjusted: boolean;
};
type Installment = {
  month: string;
  date: string;
  interest: number;
  principal: number;
  balanceAfter: number;
};
export type Loan = {
  id: number;
  name: string;
  principal: number;
  annualRate: string;
  repayment: Repayment;
  termMonths: number;
  paymentDay: number;
  startMonth: string;
  debtAssetId: number | null;
  debtAssetName: string | null;
  categoryHidden: boolean;
  balance: number;
  paidMonths: number;
  paid: PaidMonth[];
  schedule: Installment[];
};

export const loansPath = '/api/ledger/loans';
export const repaymentLabels: Record<Repayment, string> = {
  equal_payment: 'Equal payment',
  equal_principal: 'Equal principal',
  interest_only: 'Interest only',
};
export const previewRows = 12;

export const parseWon = (text: string) => wonFromDigits(withoutThousands(text));
export const ratePattern = RATE_PATTERN;

export type LoanDraft = {
  name: string;
  principal: string;
  annualRate: string;
  repayment: Repayment;
  termMonths: string;
  paymentDay: string;
  startMonth: string;
  debtAssetId: string;
};

export type SaveBody = {
  name: string;
  annualRate: string;
  paymentDay: number;
  principal?: number | undefined;
  repayment?: Repayment;
  termMonths?: number;
  startMonth?: string;
  debtAssetId?: number;
};
