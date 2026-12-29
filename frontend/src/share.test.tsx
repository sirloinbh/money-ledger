import { fireEvent, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import type { Share } from './lib/share-target';
import { SharePage } from './share';
import { must } from './test/must';
import { renderWithQuery } from './test/query';

// #1318 The /share route: a shared text prefills the memo, a shared photo becomes the receipt, and nothing is written
// until the form is saved. The share itself (what the service worker stored) is faked; the API is a fake fetch.
const taken: { share: Share | null; calls: number } = vi.hoisted(() => ({ share: null, calls: 0 }));
vi.mock('./lib/share-target', () => ({
  readShare: () => {
    taken.calls += 1;
    return Promise.resolve(taken.share);
  },
}));

const health = { state: 'ok', today: '2026-12-05' } as const;
let requests: { method: string; url: string; type?: string | undefined; body: unknown }[];
let photoFails: boolean;
let latest: { id: number; categoryId: number; merchant: string }[];

const share = (patch: Partial<Share> = {}): Share => ({
  title: '',
  text: '',
  url: '',
  combined: 'Cafe 4,500 https://example.com/r/1',
  files: [],
  skipped: 0,
  failed: false,
  ...patch,
});
const photo = (type = 'image/jpeg', size = 3) => {
  const blob = new Blob(['x'], { type });
  Object.defineProperty(blob, 'size', { value: size });
  return { name: 'receipt', type, blob };
};

beforeEach(() => {
  taken.share = null;
  taken.calls = 0;
  requests = [];
  photoFails = false;
  latest = [];
  URL.createObjectURL = vi.fn(() => 'blob:preview');
  URL.revokeObjectURL = vi.fn();
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      const headers = init?.headers as Record<string, string> | undefined;
      const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : init?.body;
      requests.push({ method, url, type: headers?.['content-type'], body });
      if (method === 'GET' && url === '/api/ledger/categories')
        return Promise.resolve(
          new Response(
            JSON.stringify({
              categories: [
                { id: 1, kind: 'expense', name: 'Food', hidden: false },
                { id: 2, kind: 'expense', name: 'Household', hidden: false },
              ],
            }),
          ),
        );
      if (method === 'GET' && url === '/api/ledger/entries?page=1&size=100')
        return Promise.resolve(
          new Response(
            JSON.stringify({
              entries: latest,
              total: latest.length,
            }),
          ),
        );
      if (method === 'POST' && url === '/api/ledger/entries')
        return Promise.resolve(new Response(JSON.stringify({ entry: { id: 9 } }), { status: 201 }));
      if (method === 'POST' && url === '/api/ledger/entries/9/photos')
        return Promise.resolve(
          photoFails
            ? new Response(JSON.stringify({ error: 'Receipt photos are not set up' }), {
                status: 503,
              })
            : new Response(JSON.stringify({ photo: { id: 1 } }), { status: 201 }),
        );
      return Promise.reject(new Error(`unexpected ${method} ${url}`));
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

const open = () =>
  renderWithQuery(
    <MemoryRouter initialEntries={['/share?id=abc']}>
      <SharePage health={health} />
    </MemoryRouter>,
  );
const writes = () => requests.filter((request) => request.method !== 'GET');

test('says so when nothing was shared or the share was already used', async () => {
  open();
  expect(await screen.findByText(/Nothing was shared/)).toBeTruthy();
  expect(writes()).toHaveLength(0);
});

test('prefills the memo from the shared text and writes nothing until the form is saved', async () => {
  taken.share = share();
  open();
  expect(await screen.findByLabelText('Note')).toHaveValue('Cafe 4,500 https://example.com/r/1');
  expect(taken.calls).toBe(1);
  expect(writes()).toHaveLength(0);
});

test('saves the payment with the shared photo as its receipt', async () => {
  taken.share = share({ files: [photo()] });
  open();
  expect(await screen.findByAltText('Shared receipt')).toBeTruthy();
  fireEvent.change(await screen.findByLabelText('Amount (KRW)'), { target: { value: '4,500' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add entry' }));
  expect(await screen.findByText('Expense ₩4,500 recorded with the receipt photo')).toBeTruthy();
  const [entryWrite, receiptWrite] = writes();
  const entry = must(entryWrite);
  const receipt = must(receiptWrite);
  expect(entry.url).toBe('/api/ledger/entries');
  expect(entry.body).toMatchObject({
    amount: 4500,
    memo: 'Cafe 4,500 https://example.com/r/1',
    kind: 'expense',
  });
  expect(receipt.url).toBe('/api/ledger/entries/9/photos');
  expect(receipt.type).toBe('image/jpeg');
});

// #580 The page dropped the parts and said "recorded".
const splitPayment = async (amounts: [string, string]) => {
  taken.share = share();
  open();
  await screen.findByRole('option', { name: 'Household' });
  fireEvent.change(screen.getByLabelText('Amount (KRW)'), { target: { value: '50000' } });
  fireEvent.click(screen.getByRole('button', { name: 'Split this payment' }));
  for (const [index, amount] of amounts.entries()) {
    const part = index + 1;
    fireEvent.change(screen.getByLabelText(`Part ${part} category`), {
      target: { value: String(part) },
    });
    fireEvent.change(screen.getByLabelText(`Part ${part} amount`), {
      target: { value: amount },
    });
  }
  fireEvent.click(screen.getByRole('button', { name: 'Add entry' }));
};

test('a split payment is saved with its parts', async () => {
  await splitPayment(['30000', '20000']);
  expect(await screen.findByText('Expense ₩50,000 recorded')).toBeTruthy();
  expect(must(writes()[0]).body).toMatchObject({
    amount: 50000,
    splits: [
      { categoryId: 1, amount: 30000 },
      { categoryId: 2, amount: 20000 },
    ],
  });
});

test('parts that do not add up are refused with the message of the entry screen', async () => {
  await splitPayment(['30000', '10000']);
  expect(
    await screen.findByText('The parts add up to ₩40,000 but the payment is ₩50,000'),
  ).toBeTruthy();
  expect(writes()).toHaveLength(0);
});

test('the photo can be left off the payment', async () => {
  taken.share = share({ files: [photo('image/png')] });
  open();
  fireEvent.click(await screen.findByLabelText('Attach this photo to the payment'));
  fireEvent.change(await screen.findByLabelText('Amount (KRW)'), { target: { value: '1000' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add entry' }));
  expect(await screen.findByText('Expense ₩1,000 recorded')).toBeTruthy();
  expect(writes()).toHaveLength(1);
});

test('keeps the saved payment and says so when only the photo fails', async () => {
  taken.share = share({ files: [photo()] });
  photoFails = true;
  open();
  fireEvent.change(await screen.findByLabelText('Amount (KRW)'), { target: { value: '1000' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add entry' }));
  expect(
    await screen.findByText(
      /recorded, but the photo could not be attached: Receipt photos are not set up/,
    ),
  ).toBeTruthy();
});

test('tells how many shared images cannot be used and attaches only a JPEG or PNG up to 8 MB', async () => {
  taken.share = share({
    skipped: 1,
    files: [photo('image/webp'), photo('image/jpeg', 9 * 1024 * 1024), photo('image/png')],
  });
  open();
  expect(await screen.findByText(/3 shared images were left out/)).toBeTruthy();
  await waitFor(() => expect(screen.getByAltText('Shared receipt')).toBeTruthy());
});

test('explains a share the service worker could not read', async () => {
  taken.share = share({ failed: true, combined: '' });
  open();
  expect(await screen.findByText(/The share could not be read/)).toBeTruthy();
});

test('offers the merchants and categories of the latest entries (#587)', async () => {
  latest = [{ id: 1, categoryId: 2, merchant: 'Neighborhood bakery' }];
  taken.share = share();
  open();
  expect(await screen.findByRole('group', { name: 'Recent' })).toHaveTextContent('Household');
  fireEvent.change(screen.getByRole('combobox', { name: 'Merchant' }), {
    target: { value: 'Neigh' },
  });
  expect(await screen.findByRole('option', { name: 'Neighborhood bakery' })).toBeInTheDocument();
});
