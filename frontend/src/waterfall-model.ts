// #457 The month as a waterfall: the income, minus fixed costs, loan interest, savings and the other spending, down
// to what is left over. The server sends the amounts (`flow` of GET /api/ledger/summary); this turns them into steps
// with a start and an end, so the chart and its table read from the same list.

export type Flow = {
  income: number;
  fixedCosts: number;
  loans: number;
  savings: number;
  otherSpending: number;
  leftOver: number;
};

export type WaterfallStep = {
  id: 'income' | 'fixed' | 'loans' | 'savings' | 'other' | 'left';
  label: string;
  /** What the step adds (a total) or takes away (a deduction), always 0 or more. */
  amount: number;
  /** `total` bars stand on the zero line; `deduction` bars hang from the running total. */
  kind: 'total' | 'deduction';
  /** The running total before and after the step. */
  from: number;
  to: number;
};

/** The steps in order. Each deduction starts where the one before ended, and the last total is `flow.leftOver`. */
export function waterfallSteps(flow: Flow): WaterfallStep[] {
  const deductions: [WaterfallStep['id'], string, number][] = [
    ['fixed', 'Fixed costs', flow.fixedCosts],
    ['loans', 'Loan interest', flow.loans],
    ['savings', 'Savings', flow.savings],
    ['other', 'Other spending', flow.otherSpending],
  ];
  const steps: WaterfallStep[] = [
    { id: 'income', label: 'Income', amount: flow.income, kind: 'total', from: 0, to: flow.income },
  ];
  let running = flow.income;
  for (const [id, label, amount] of deductions) {
    steps.push({ id, label, amount, kind: 'deduction', from: running, to: running - amount });
    running -= amount;
  }
  steps.push({
    id: 'left',
    label: 'Left over',
    amount: running,
    kind: 'total',
    from: 0,
    to: running,
  });
  return steps;
}

/** True when there is nothing to draw: no income and no spending or savings. */
export const flowIsEmpty = (flow: Flow) =>
  flow.income === 0 && flow.fixedCosts + flow.loans + flow.savings + flow.otherSpending === 0;
