import { expect, test } from 'vitest';

import { must } from './test/must';
import { type Flow, flowIsEmpty, waterfallSteps } from './waterfall-model';

const june: Flow = {
  income: 3_000_000,
  fixedCosts: 500_000,
  loans: 40_000,
  savings: 300_000,
  otherSpending: 160_000,
  leftOver: 2_000_000,
};

test('the steps of a fixture month add up to what is left over', () => {
  const steps = waterfallSteps(june);
  expect(steps.map((step) => step.label)).toEqual([
    'Income',
    'Fixed costs',
    'Loan interest',
    'Savings',
    'Other spending',
    'Left over',
  ]);
  const income = must(steps[0]);
  const left = must(steps.at(-1));
  const deducted = steps
    .filter((step) => step.kind === 'deduction')
    .reduce((sum, s) => sum + s.amount, 0);
  expect(income.amount - deducted).toBe(left.amount);
  expect(left.amount).toBe(june.leftOver);
});

test('each deduction hangs from where the one before ended', () => {
  const steps = waterfallSteps(june);
  expect(steps.map((step) => [step.from, step.to])).toEqual([
    [0, 3_000_000],
    [3_000_000, 2_500_000],
    [2_500_000, 2_460_000],
    [2_460_000, 2_160_000],
    [2_160_000, 2_000_000],
    [0, 2_000_000],
  ]);
});

test('spending above the income gives a negative left over', () => {
  const steps = waterfallSteps({
    income: 100,
    fixedCosts: 150,
    loans: 0,
    savings: 0,
    otherSpending: 0,
    leftOver: -50,
  });
  expect(steps.at(-1)).toMatchObject({ amount: -50, from: 0, to: -50 });
});

test('a month with nothing in it is empty', () => {
  expect(
    flowIsEmpty({ income: 0, fixedCosts: 0, loans: 0, savings: 0, otherSpending: 0, leftOver: 0 }),
  ).toBe(true);
  expect(flowIsEmpty(june)).toBe(false);
});
