import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, expect, test, vi } from 'vitest';

import { App } from './app';
import { preloadPages } from './pages';
import { testQueryClient } from './test/query';

// The pages are lazy chunks (#450); load them once so each test sees a page the moment it navigates.
beforeAll(async () => {
  await preloadPages();
}, 60_000);

// #403: the top bar search finds this app's records and opens the screen of the one the owner picks.
afterEach(() => {
  vi.unstubAllGlobals();
});

const empty = { goals: [], assets: [], categories: [], entries: [], suggestions: [] };

test('a word from a saved record shows the record in the search and opens its screen', async () => {
  const asked: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) => {
      asked.push(url);
      if (url === '/api/settings')
        return Promise.resolve(new Response(JSON.stringify({ settings: {}, saved: true })));
      if (url === '/api/health')
        return Promise.resolve(new Response(JSON.stringify({ today: '2026-11-10' })));
      if (url.startsWith('/api/search?')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              results: [
                {
                  title: 'Zebra Cafe',
                  href: '/ledger?from=2026-11-10&to=2026-11-10',
                  kind: 'content',
                  snippet: '2026-11-10 · Expense · ₩4,500',
                },
              ],
            }),
          ),
        );
      }
      return Promise.resolve(new Response(JSON.stringify(empty)));
    }),
  );
  window.history.replaceState(null, '', '/goals');
  render(<App queryClient={testQueryClient()} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Search this app' }));
  fireEvent.change(screen.getByRole('combobox', { name: 'Search this app' }), {
    target: { value: 'zebra' },
  });
  const option = await screen.findByRole('option', { name: /Zebra Cafe/ }, { timeout: 2000 });
  expect(asked).toContain('/api/search?q=zebra');
  expect(option).toHaveTextContent('2026-11-10 · Expense · ₩4,500');
  expect(screen.getByRole('group', { name: 'Content' })).toBeInTheDocument();
  fireEvent.click(option);
  expect(window.location.pathname).toBe('/ledger');
  expect(window.location.search).toBe('?from=2026-11-10&to=2026-11-10');
});
