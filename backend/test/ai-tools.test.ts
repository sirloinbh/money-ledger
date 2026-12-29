import assert from 'node:assert/strict';
import { test } from 'node:test';

import { tools } from '../src/ai-tools.js';
import { describeTool } from '../src/standard/tools.js';
import { must } from './must.js';

// #616 The dates come from the shared contract (zod/mini); the tool list must still describe them.
const listEntries = must(tools.find((tool) => tool.name === 'list_entries'));

test('list_entries describes its dates with the YYYY-MM-DD pattern', () => {
  const { inputSchema } = describeTool(listEntries, 'money-ledger');
  const { properties, required } = inputSchema as {
    properties: Record<string, unknown>;
    required: string[];
  };
  const date = { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' };
  assert.deepEqual([properties['from'], properties['to']], [date, date]);
  assert.deepEqual(required, ['from', 'to']);
});

test('list_entries refuses a wrong date with the shared messages', async () => {
  const message = async (from: unknown) => {
    const result = await listEntries.input['~standard'].validate({ from, to: '2026-12-31' });
    return must(result.issues?.[0]).message;
  };
  assert.equal(await message('2026-1-5'), 'Enter the date as YYYY-MM-DD');
  assert.equal(await message(20261231), 'Enter the date as YYYY-MM-DD');
  assert.equal(await message('2026-02-30'), 'That date does not exist');
  assert.equal(await message('1899-12-31'), 'Enter a date between 1900 and 2100');
});
