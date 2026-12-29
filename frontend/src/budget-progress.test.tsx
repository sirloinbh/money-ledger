import { act, fireEvent, screen, within } from '@testing-library/react';
import { MemoryRouter, useNavigate } from 'react-router';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { BudgetProgress } from './budget-progress';
import { ledgerKey } from './ledger-query';
import { findLive, getLive } from './test/live';
import { forgetQueryClient, renderWithQuery, testQueryClient } from './test/query';

const base = { hidden: false, remaining: null, over: null, percent: null, status: 'unset' };
const november = {
  month: '2026-11',
  budgets: [
    {
      ...base,
      categoryId: 1,
      name: 'Food',
      spent: 337500,
      budget: 300000,
      budgetMonth: '2026-11',
      remaining: 0,
      over: 37500,
      percent: '112.5',
      status: 'over',
    },
    {
      ...base,
      categoryId: 3,
      name: 'Housing',
      spent: 1000,
      budget: 80000,
      budgetMonth: '2026-08',
      remaining: 79000,
      over: 0,
      percent: '1.3',
      status: 'within',
    },
    { ...base, categoryId: 4, name: 'Phone', spent: 12000, budget: null, budgetMonth: null },
    {
      ...base,
      categoryId: 7,
      name: 'Leisure',
      hidden: true,
      spent: 7000,
      budget: null,
      budgetMonth: null,
    },
  ],
};

// October as a reload after a save answers it: one row, so a test can see that answer arrive (#182).
const octoberReloaded = {
  month: '2026-10',
  budgets: [{ ...base, categoryId: 1, name: 'Food', spent: 5000, budget: null, budgetMonth: null }],
};

type Call = { url: string; method: string; body?: unknown };
let calls: Call[];
let answer: (call: Call) => Promise<Response>;
const json = (body: unknown, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(body), { status }));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-02T15:30:00Z')); // 2026-11-03 in Seoul
  calls = [];
  answer = (call) =>
    call.method === 'PUT'
      ? json({ budget: call.body })
      : json(call.url.endsWith('2026-11') ? november : { month: '2026-10', budgets: [] });
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      const call = {
        url,
        method: init?.method ?? 'GET',
        body: init?.body ? JSON.parse(String(init.body)) : undefined,
      };
      calls.push(call);
      return answer(call);
    }),
  );
});

afterEach(() => {
  vi.useRealTimers();
});

/** A link-like button that moves the summary month, as the monthly summary does. */
function GoMonth({ to }: { to: string }) {
  const navigate = useNavigate();
  return (
    <button type="button" onClick={() => void navigate(`/ledger?month=${to}`)}>
      Go to {to}
    </button>
  );
}

const show = (path = '/ledger') =>
  renderWithQuery(
    <MemoryRouter initialEntries={[path]}>
      <BudgetProgress />
      <GoMonth to="2026-10" />
    </MemoryRouter>,
  );
const row = (name: string) =>
  screen.getByRole('button', { name: `Edit ${name} budget` }).closest('li') as HTMLElement;
const gets = () => calls.filter((call) => call.method === 'GET').map((call) => call.url);

test('the summary month: over, under and unset budgets, each said in words', async () => {
  show();
  await screen.findByText('Budget by category');
  await screen.findByRole('button', { name: 'Edit Food budget' });
  expect(gets()).toEqual(['/api/ledger/budgets?month=2026-11']);
  expect(screen.getByText('As of November 2026')).toBeInTheDocument();

  // Over: the excess in words next to an icon, in the error color, and a full red bar.
  const food = row('Food');
  expect(food).toHaveTextContent('₩337,500 / ₩300,000');
  const excess = within(food).getByText('₩37,500 over (112.5%)');
  expect(excess).toHaveClass('text-destructive');
  expect(excess.querySelector('svg')).not.toBeNull();
  const foodBar = food.querySelector('[aria-hidden="true"] > div') as HTMLElement;
  expect(foodBar).toHaveClass('bg-destructive');
  // The bullet track runs 12% past the larger of the two: the bar is the spending, the line is the budget.
  expect(Number.parseFloat(foodBar.style.width)).toBeCloseTo((337_500 / (337_500 * 1.12)) * 100, 1);
  const foodLine = food.querySelector('[data-slot="budget-line"]') as HTMLElement;
  expect(foodLine.style.left).toContain(
    `${((300_000 / (337_500 * 1.12)) * 100).toFixed(2).slice(0, 4)}`,
  );

  // Under: what is left, and the month the budget carries on from.
  const housing = row('Housing');
  expect(housing).toHaveTextContent('₩1,000 / ₩80,000');
  expect(within(housing).getByText('₩79,000 left (1.3%)')).toBeInTheDocument();
  expect(within(housing).getByText('Budget set in August 2026')).toBeInTheDocument();
  const housingBar = housing.querySelector('[aria-hidden="true"] > div') as HTMLElement;
  expect(Number.parseFloat(housingBar.style.width)).toBeCloseTo((1_000 / (80_000 * 1.12)) * 100, 1);
  expect(housingBar).not.toHaveClass('bg-destructive');

  // No budget: Not set instead of a progress bar.
  const phone = row('Phone');
  expect(within(phone).getByText('Not set')).toBeInTheDocument();
  expect(phone).toHaveTextContent('Spent ₩12,000 · set a budget to see progress');
  expect(phone.querySelector('[aria-hidden="true"] > div')).toBeNull();
  expect(row('Leisure')).toHaveTextContent('Leisure (hidden)');
});

test('the spending review lists what reached or passed its budget, with the reason (#61)', async () => {
  const reached = {
    ...base,
    categoryId: 2,
    name: 'Transport',
    // Hidden, but with spending this month: still reviewed, marked like its row.
    hidden: true,
    spent: 50000,
    budget: 50000,
    budgetMonth: '2026-11',
    remaining: 0,
    over: 0,
    percent: '100.0',
    status: 'reached',
  };
  answer = () =>
    json({ ...november, budgets: [november.budgets[0], reached, ...november.budgets.slice(1)] });
  show();
  const review = within(
    (await screen.findByRole('heading', { name: 'Spending review' })).closest(
      '[data-slot="card"]',
    ) as HTMLElement,
  );
  expect(
    review.getByText('2 categories reached their budget in November 2026.'),
  ).toBeInTheDocument();
  const items = within(review.getByRole('list', { name: 'Overspending' })).getAllByRole('listitem');
  expect(items.map((item) => item.textContent)).toEqual([
    'Food: spent ₩337,500 of a ₩300,000 budget, ₩37,500 more (112.5%)',
    'Transport (hidden): spent ₩50,000, all of the ₩50,000 budget (100.0%)',
  ]);
  // Below the budget or without one: not in the review.
  expect(review.queryByText(/Housing|Phone/)).toBeNull();

  // Exactly the budget is overspending on its row too: the warning color, an icon, and the words.
  const transport = row('Transport');
  const note = within(transport).getByText('Budget reached (100.0%)');
  expect(note).toHaveClass('text-destructive');
  expect(note.querySelector('svg')).not.toBeNull();
  expect(transport.querySelector('[aria-hidden="true"] > div')).toHaveClass('bg-destructive');
});

test('the spending review says when nothing reached its budget, or when no budget is set', async () => {
  answer = () => json({ ...november, budgets: november.budgets.slice(1) });
  const { unmount } = show();
  expect(
    await screen.findByText('No category has reached its budget in November 2026.'),
  ).toBeInTheDocument();
  expect(screen.queryByRole('list', { name: 'Overspending' })).toBeNull();
  unmount();
  // Another visit: the app opens again with an empty cache.
  forgetQueryClient();

  answer = () => json({ ...november, budgets: november.budgets.slice(2) });
  show();
  expect(
    await screen.findByText('Set a budget for a category below to review its spending.'),
  ).toBeInTheDocument();
});

test('the month in the address, and another month reloads and closes an open form', async () => {
  show('/ledger?month=2026-11');
  fireEvent.click(await screen.findByRole('button', { name: 'Edit Food budget' }));
  expect(screen.getByLabelText('Food budget (KRW)')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Go to 2026-10' }));
  expect(await screen.findByText('There are no expense categories.')).toBeInTheDocument();
  expect(gets()).toEqual([
    '/api/ledger/budgets?month=2026-11',
    '/api/ledger/budgets?month=2026-10',
  ]);
  expect(screen.getByText('As of October 2026')).toBeInTheDocument();
  expect(screen.queryByLabelText('Food budget (KRW)')).not.toBeInTheDocument();
});

test('Edit saves the budget from this month on, with thousands commas, then reloads', async () => {
  show();
  const edit = await screen.findByRole('button', { name: 'Edit Food budget' });
  fireEvent.click(edit);
  const input = screen.getByLabelText('Food budget (KRW)');
  expect(input).toHaveValue('300000');
  await vi.waitFor(() => expect(input).toHaveFocus());

  fireEvent.change(input, { target: { value: '350,000' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(
    await screen.findByText('Food budget set to ₩350,000 from November 2026'),
  ).toBeInTheDocument();
  expect(calls.find((call) => call.method === 'PUT')).toEqual({
    url: '/api/ledger/budgets/1',
    method: 'PUT',
    body: { month: '2026-11', amount: 350000 },
  });
  await vi.waitFor(() => expect(gets()).toHaveLength(2));
  expect(screen.queryByLabelText('Food budget (KRW)')).not.toBeInTheDocument();
  await vi.waitFor(() =>
    expect(screen.getByRole('button', { name: 'Edit Food budget' })).toHaveFocus(),
  );
});

test('a save also refreshes a month seen before, since a budget carries on to later months (#213)', async () => {
  let octoberLoads = 0;
  answer = (call) => {
    if (call.method === 'PUT') return json({ budget: call.body });
    if (call.url.endsWith('2026-11')) return json(november);
    octoberLoads += 1;
    return json(octoberLoads === 1 ? { month: '2026-10', budgets: [] } : octoberReloaded);
  };
  renderWithQuery(
    <MemoryRouter initialEntries={['/ledger']}>
      <BudgetProgress />
      <GoMonth to="2026-10" />
      <GoMonth to="2026-11" />
    </MemoryRouter>,
  );
  await screen.findByRole('button', { name: 'Edit Food budget' });
  // October is seen once, so its rows are in the cache; back on November they show from the cache too.
  fireEvent.click(screen.getByRole('button', { name: 'Go to 2026-10' }));
  await screen.findByText('There are no expense categories.');
  fireEvent.click(screen.getByRole('button', { name: 'Go to 2026-11' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Edit Food budget' }));
  fireEvent.change(screen.getByLabelText('Food budget (KRW)'), { target: { value: '1000' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await screen.findByText('Food budget set to ₩1,000 from November 2026');

  // The save made every month's budgets stale: October loads again instead of showing its old rows.
  fireEvent.click(screen.getByRole('button', { name: 'Go to 2026-10' }));
  expect(await screen.findByRole('button', { name: 'Edit Food budget' })).toBeInTheDocument();
  expect(octoberLoads).toBe(2);
});

test('an empty field saves 0: no budget from this month on', async () => {
  show();
  fireEvent.click(await screen.findByRole('button', { name: 'Edit Housing budget' }));
  fireEvent.change(screen.getByLabelText('Housing budget (KRW)'), { target: { value: '' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(
    await screen.findByText('Housing budget changed to not set from November 2026'),
  ).toBeInTheDocument();
  expect(calls.find((call) => call.method === 'PUT')?.body).toEqual({
    month: '2026-11',
    amount: 0,
  });
});

test('a budget that is not a whole number is refused before any request', async () => {
  show();
  fireEvent.click(await screen.findByRole('button', { name: 'Edit Phone budget' }));
  const input = screen.getByLabelText('Phone budget (KRW)');
  expect(input).toHaveValue('');
  for (const value of ['12.5', '-100', '1k', '1,00']) {
    fireEvent.change(input, { target: { value } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(getLive('alert')).toHaveTextContent(
      'Enter the budget as a whole number of won, from 0 to ₩1 trillion',
    );
    expect(input).toHaveAttribute('aria-invalid', 'true');
  }
  expect(calls.some((call) => call.method === 'PUT')).toBe(false);
});

test('a failed save says why and keeps the form with what was typed', async () => {
  answer = (call) =>
    call.method === 'PUT' ? json({ error: 'Expense category not found' }, 404) : json(november);
  show();
  fireEvent.click(await screen.findByRole('button', { name: 'Edit Food budget' }));
  fireEvent.change(screen.getByLabelText('Food budget (KRW)'), { target: { value: '1000' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(await findLive('alert')).toHaveTextContent('Expense category not found');
  expect(screen.getByLabelText('Food budget (KRW)')).toHaveValue('1000');
});

test('Cancel closes the form without saving and returns the focus', async () => {
  show();
  fireEvent.click(await screen.findByRole('button', { name: 'Edit Food budget' }));
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByLabelText('Food budget (KRW)')).not.toBeInTheDocument();
  await vi.waitFor(() =>
    expect(screen.getByRole('button', { name: 'Edit Food budget' })).toHaveFocus(),
  );
  expect(calls.some((call) => call.method === 'PUT')).toBe(false);
});

test('a failed load says so, and Try again loads it again', async () => {
  answer = () => json({ error: 'Server error' }, 500);
  show();
  expect(await screen.findByText('Could not load the budgets.')).toBeInTheDocument();
  answer = () => json(november);
  fireEvent.click(screen.getByRole('button', { name: 'Retry loading budgets' }));
  expect(screen.getByRole('heading', { name: 'Budget by category' })).toHaveFocus();
  expect(await screen.findByRole('button', { name: 'Edit Food budget' })).toBeInTheDocument();
});

test('a ledger change elsewhere (ledgerKey) reloads the same month', async () => {
  show();
  await screen.findByRole('button', { name: 'Edit Food budget' });
  await act(() => testQueryClient().invalidateQueries({ queryKey: ledgerKey }));
  await vi.waitFor(() => expect(gets()).toHaveLength(2));
  expect(gets()[1]).toBe(gets()[0]);
});

test('a save that ends after the summary moved to another month reloads that month', async () => {
  let finish: (value: Response) => void = () => undefined;
  let octoberLoads = 0;
  answer = (call) => {
    if (call.method === 'PUT') {
      return new Promise<Response>((resolve) => {
        finish = resolve;
      });
    }
    if (call.url.endsWith('2026-11')) return json(november);
    octoberLoads += 1;
    return json(octoberLoads === 1 ? { month: '2026-10', budgets: [] } : octoberReloaded);
  };
  show();
  fireEvent.click(await screen.findByRole('button', { name: 'Edit Food budget' }));
  fireEvent.change(screen.getByLabelText('Food budget (KRW)'), { target: { value: '1000' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  fireEvent.click(screen.getByRole('button', { name: 'Go to 2026-10' }));
  expect(await screen.findByText('There are no expense categories.')).toBeInTheDocument();

  finish(new Response(JSON.stringify({ budget: {} })));
  await vi.waitFor(() => expect(gets()).toHaveLength(3));
  expect(gets()[2]).toBe('/api/ledger/budgets?month=2026-10');
  // The reloaded October is shown (not November): its own row arrives, with no sleep needed.
  expect(
    await screen.findByText('Spent ₩5,000 · set a budget to see progress'),
  ).toBeInTheDocument();
  expect(screen.getByText('As of October 2026')).toBeInTheDocument();
  expect(
    screen
      .getByRole('heading', { name: 'Budget by category' })
      .closest('section')!
      .querySelector('[aria-busy]'),
  ).toBeNull();
});

test('a month whose first load started during a save is loaded again after it (#213)', async () => {
  let finishSave: (value: Response) => void = () => undefined;
  let finishFirstOctober: (value: Response) => void = () => undefined;
  let octoberLoads = 0;
  answer = (call) => {
    if (call.method === 'PUT') {
      return new Promise<Response>((resolve) => {
        finishSave = resolve;
      });
    }
    if (call.url.endsWith('2026-11')) return json(november);
    octoberLoads += 1;
    // The first October read started before the save was stored, so it answers without it, and last.
    if (octoberLoads === 1) {
      return new Promise<Response>((resolve) => {
        finishFirstOctober = resolve;
      });
    }
    return json(octoberReloaded);
  };
  show();
  fireEvent.click(await screen.findByRole('button', { name: 'Edit Food budget' }));
  fireEvent.change(screen.getByLabelText('Food budget (KRW)'), { target: { value: '1000' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  fireEvent.click(screen.getByRole('button', { name: 'Go to 2026-10' }));
  await vi.waitFor(() => expect(octoberLoads).toBe(1));

  finishSave(new Response(JSON.stringify({ budget: {} })));
  expect(
    await screen.findByText('Spent ₩5,000 · set a budget to see progress'),
  ).toBeInTheDocument();
  await act(async () => {
    finishFirstOctober(new Response(JSON.stringify({ month: '2026-10', budgets: [] })));
    await Promise.resolve();
  });
  expect(screen.getByText('Spent ₩5,000 · set a budget to see progress')).toBeInTheDocument();
  expect(octoberLoads).toBe(2);
});

test('a row that is no longer listed after the save gives the focus to the title', async () => {
  let saved = false;
  answer = (call) => {
    if (call.method === 'PUT') {
      saved = true;
      return json({ budget: call.body });
    }
    // A hidden category listed only for its budget: unset, it is left out.
    return json(
      saved
        ? { ...november, budgets: november.budgets.filter((budget) => budget.name !== 'Phone') }
        : november,
    );
  };
  show();
  fireEvent.click(await screen.findByRole('button', { name: 'Edit Phone budget' }));
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await vi.waitFor(() =>
    expect(screen.queryByRole('button', { name: 'Edit Phone budget' })).not.toBeInTheDocument(),
  );
  await vi.waitFor(() =>
    expect(screen.getByRole('heading', { name: 'Budget by category' })).toHaveFocus(),
  );
});

test('a save that ends late leaves another row being edited alone, and the focus where it is', async () => {
  let finish: (value: Response) => void = () => undefined;
  let put = false;
  answer = (call) => {
    if (call.method === 'PUT') {
      put = true;
      return new Promise<Response>((resolve) => {
        finish = resolve;
      });
    }
    // After the save the Food budget is ₩1,000, so the test can see the reload arrive (#182).
    return json(
      put
        ? {
            ...november,
            budgets: november.budgets.map((row) =>
              row.name === 'Food' ? { ...row, budget: 1000 } : row,
            ),
          }
        : november,
    );
  };
  show();
  fireEvent.click(await screen.findByRole('button', { name: 'Edit Food budget' }));
  fireEvent.change(screen.getByLabelText('Food budget (KRW)'), { target: { value: '1000' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  // While the save is on its way, another row is opened and typed in.
  fireEvent.click(screen.getByRole('button', { name: 'Edit Housing budget' }));
  const other = screen.getByLabelText('Housing budget (KRW)');
  fireEvent.change(other, { target: { value: '90000' } });
  await vi.waitFor(() => expect(other).toHaveFocus());

  finish(new Response(JSON.stringify({ budget: {} })));
  expect(
    await screen.findByText('Food budget set to ₩1,000 from November 2026'),
  ).toBeInTheDocument();
  await vi.waitFor(() => expect(gets()).toHaveLength(2));
  expect(await screen.findByText('/ ₩1,000')).toBeInTheDocument();
  expect(screen.getByLabelText('Housing budget (KRW)')).toHaveValue('90000');
  expect(screen.getByLabelText('Housing budget (KRW)')).toHaveFocus();
});

test('a save that ends after a month change leaves the focus on what was pressed', async () => {
  let finish: (value: Response) => void = () => undefined;
  let octoberLoads = 0;
  answer = (call) => {
    if (call.method === 'PUT') {
      return new Promise<Response>((resolve) => {
        finish = resolve;
      });
    }
    if (call.url.endsWith('2026-11')) return json(november);
    octoberLoads += 1;
    return json(octoberLoads === 1 ? { month: '2026-10', budgets: [] } : octoberReloaded);
  };
  show();
  fireEvent.click(await screen.findByRole('button', { name: 'Edit Food budget' }));
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  const monthButton = screen.getByRole('button', { name: 'Go to 2026-10' });
  monthButton.focus();
  fireEvent.click(monthButton);
  await screen.findByText('There are no expense categories.');
  finish(new Response(JSON.stringify({ budget: {} })));
  await vi.waitFor(() => expect(gets()).toHaveLength(3));
  // The reload has arrived (its row is shown) and the focus did not move.
  expect(
    await screen.findByText('Spent ₩5,000 · set a budget to see progress'),
  ).toBeInTheDocument();
  expect(monthButton).toHaveFocus();
});

test('while another month loads, the dimmed rows of the last one cannot be edited', async () => {
  let october: (value: Response) => void = () => undefined;
  answer = (call) =>
    call.url.endsWith('2026-11')
      ? json(november)
      : new Promise<Response>((resolve) => {
          october = resolve;
        });
  show();
  await screen.findByRole('button', { name: 'Edit Food budget' });
  fireEvent.click(screen.getByRole('button', { name: 'Go to 2026-10' }));
  await vi.waitFor(() => expect(screen.getByText('As of October 2026')).toBeInTheDocument());
  // November's rows stay dimmed until October arrives: no Edit, and their own month in the labels.
  expect(screen.getByRole('button', { name: 'Edit Food budget' })).toBeDisabled();
  expect(screen.getByText('Budget set in August 2026')).toBeInTheDocument();
  expect(screen.queryByText('Budget set in November 2026')).not.toBeInTheDocument();
  october(new Response(JSON.stringify({ month: '2026-10', budgets: [] })));
  expect(await screen.findByText('There are no expense categories.')).toBeInTheDocument();
});

test('an error about a form goes away with the form when the month changes', async () => {
  show();
  fireEvent.click(await screen.findByRole('button', { name: 'Edit Food budget' }));
  fireEvent.change(screen.getByLabelText('Food budget (KRW)'), { target: { value: 'abc' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(getLive('alert')).toHaveTextContent(
    'Enter the budget as a whole number of won, from 0 to ₩1 trillion',
  );
  fireEvent.click(screen.getByRole('button', { name: 'Go to 2026-10' }));
  await screen.findByText('There are no expense categories.');
  expect(
    screen.queryByText('Enter the budget as a whole number of won, from 0 to ₩1 trillion'),
  ).not.toBeInTheDocument();
});

test('the names in the review and in the rows open the entries of the month shown (#589)', async () => {
  show('/ledger?month=2026-11');
  const review = await screen.findByRole('list', { name: 'Overspending' });
  const address = '/ledger?tab=entries&month=2026-11&from=2026-11-01&to=2026-11-30&category=';
  expect(within(review).getByRole('link', { name: 'Food' })).toHaveAttribute('href', `${address}1`);
  expect(within(row('Food')).getByRole('link', { name: 'Food' })).toHaveAttribute(
    'href',
    `${address}1`,
  );
  expect(within(row('Leisure')).getByRole('link')).toHaveAttribute('href', `${address}7`);
});
