import { useState } from 'react';

import type { ApiRequest } from './query';
import { createRetryKeys } from './retry-keys';

/**
 * The `Idempotency-Key` header for create requests (#446, project-standards docs/idempotency.md), on top of the
 * shared `createRetryKeys`. One key belongs to one request: a retry of the same path and body (a double tap, a lost
 * answer) sends the same key, so the server answers with the first result instead of adding a second record. A
 * changed body gets a new key, because the server refuses one key with two different bodies. `keyed` adds the header
 * to a create (a POST) and leaves any other request alone; `done` starts over after a write succeeded.
 */
export function useCreateKey() {
  const [keys] = useState(() => createRetryKeys());
  const headersFor = (path: string, body: unknown): Record<string, string> => ({
    'Idempotency-Key': keys.keyFor(JSON.stringify([path, body])),
  });
  return {
    headersFor,
    keyed: (request: ApiRequest): ApiRequest =>
      (request.method ?? 'POST') === 'POST'
        ? { ...request, headers: { ...request.headers, ...headersFor(request.path, request.body) } }
        : request,
    done: () => keys.answered(),
  };
}
