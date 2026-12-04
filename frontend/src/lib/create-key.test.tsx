import { renderHook } from '@testing-library/react';
import { expect, test } from 'vitest';

import { useCreateKey } from './create-key';

test('a create keeps its key for the same body, gets a new key for a changed body, and done starts over', () => {
  const { result } = renderHook(() => useCreateKey());
  const send = (body: unknown) =>
    result.current.keyed({ path: '/api/ledger/entries', body }).headers?.['Idempotency-Key'];
  const first = send({ amount: 1000 });
  expect(first).toMatch(/^[0-9a-f-]{36}$/);
  expect(send({ amount: 1000 })).toBe(first);
  const changed = send({ amount: 2000 });
  expect(changed).not.toBe(first);
  result.current.done();
  expect(send({ amount: 2000 })).not.toBe(changed);
});

test('only a create (POST) gets the header, and the same body on another path is another key', () => {
  const { result } = renderHook(() => useCreateKey());
  const put = { path: '/api/ledger/entries/1', method: 'PUT', body: { amount: 1 } };
  expect(result.current.keyed(put)).toBe(put);
  const del = { path: '/api/ledger/entries/1', method: 'DELETE' };
  expect(result.current.keyed(del)).toBe(del);
  const a = result.current.keyed({ path: '/api/ledger/loans', body: { x: 1 } }).headers?.[
    'Idempotency-Key'
  ];
  const b = result.current.keyed({ path: '/api/ledger/savings', body: { x: 1 } }).headers?.[
    'Idempotency-Key'
  ];
  expect(a).not.toBe(b);
});
