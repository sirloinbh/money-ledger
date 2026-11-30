import { fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { SupportPrograms } from './support-programs';
import { renderWithQuery } from './test/query';

// #433 The program lookup box: search, results, nothing found, and the not-set-up message.
let urls: string[];
let mode: 'found' | 'none' | 'off';

beforeEach(() => {
  urls = [];
  mode = 'found';
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) => {
      urls.push(url);
      if (mode === 'off')
        return Promise.resolve(
          new Response(
            JSON.stringify({
              error: 'The program lookup is not set up: the data.go.kr key is missing',
            }),
            {
              status: 503,
            },
          ),
        );
      return Promise.resolve(
        new Response(
          JSON.stringify({
            source: 'Fake',
            programs:
              mode === 'none'
                ? []
                : [
                    {
                      id: 'F1',
                      name: 'Basic pension',
                      target: 'Aged 65 or older',
                      content: 'A monthly payment',
                      apply: 'Online',
                      agency: 'Ministry',
                      url: 'https://example.com/p/F1',
                    },
                    {
                      id: 'F2',
                      name: 'Energy voucher',
                      target: '',
                      content: '',
                      apply: '',
                      agency: '',
                      url: null,
                    },
                  ],
          }),
        ),
      );
    }),
  );
});

afterEach(() => vi.unstubAllGlobals());

const search = (text: string) => {
  fireEvent.change(screen.getByLabelText('Program to look up'), { target: { value: text } });
  fireEvent.click(screen.getByRole('button', { name: 'Search programs' }));
};

test('searching lists the programs with a link only where there is one', async () => {
  renderWithQuery(<SupportPrograms />);
  expect(screen.getByText(/does not tell whether you qualify/)).toBeInTheDocument();
  expect(urls).toEqual([]);
  expect(screen.getByRole('button', { name: 'Search programs' })).toBeDisabled();

  search('pension');
  await screen.findByText('Basic pension');
  const list = screen.getByRole('list', { name: 'Programs found' });
  expect(list).toHaveTextContent('Basic pension');
  expect(list).toHaveTextContent('Who: Aged 65 or older');
  expect(list).toHaveTextContent('How to apply: Online');
  expect(urls).toEqual(['/api/ledger/support/programs?q=pension']);
  const link = screen.getByRole('link', { name: 'Official page of Basic pension' });
  expect(link).toHaveAttribute('href', 'https://example.com/p/F1');
  expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  expect(screen.getAllByRole('link')).toHaveLength(1);
});

test('says when nothing is found', async () => {
  mode = 'none';
  renderWithQuery(<SupportPrograms />);
  search('zzz');
  expect(await screen.findByText('No programs found for zzz.')).toBeInTheDocument();
});

test('shows the server message when the lookup is not set up', async () => {
  mode = 'off';
  renderWithQuery(<SupportPrograms />);
  search('pension');
  expect(await screen.findByRole('alert', {}, { timeout: 5000 })).toHaveTextContent(
    'The program lookup is not set up',
  );
});
