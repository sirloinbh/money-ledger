import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

import type { Pool } from 'pg';

import { runBaseRateFetch } from '../src/benchmark-fetch.js';
import { ecosBaseRateSource } from '../src/prices/ecos.js';
import { runDailyFetch } from '../src/prices/fetch.js';
import { logPriceEvent } from '../src/prices/index.js';
import { koreaEximSource } from '../src/prices/koreaexim.js';

// #579 A source that keeps failing must show in the daily server report, which counts lines by a fixed text.
const errorText = '"level":"error"';
const secret = 'SENTINEL-API-KEY';
const now = new Date('2026-11-09T03:00:00Z');
/** No stored state, and every write succeeds. */
const emptyDb = { query: async () => ({ rows: [], rowCount: 0 }) } as unknown as Pool;
/** Reads work, writes fail: the failure cannot be recorded. */
const readOnlyDb = {
  query: async (text: string) => {
    if (/^\s*(INSERT|UPDATE)/i.test(text)) throw new Error('connection lost');
    return { rows: [], rowCount: 0 };
  },
} as unknown as Pool;

test('the server report counts the lines with this level', async () => {
  const report = await readFile(new URL('../../deploy/report.sh', import.meta.url), 'utf8');
  assert.ok(report.includes(`grep -F '${errorText}'`));
});

for (const { name, event, run } of [
  {
    name: 'an exchange rate fetch',
    event: 'price_fetch_failed',
    run: () =>
      runDailyFetch(
        emptyDb,
        { krx: undefined, tiingo: undefined, fx: koreaEximSource(secret) },
        now,
        logPriceEvent,
      ),
  },
  {
    name: 'a fetch whose failure cannot be recorded',
    event: 'price_state_error',
    run: () =>
      runDailyFetch(
        readOnlyDb,
        { krx: undefined, tiingo: undefined, fx: koreaEximSource(secret) },
        now,
        logPriceEvent,
      ),
  },
  {
    name: 'a base rate fetch',
    event: 'benchmark_fetch_failed',
    run: () => runBaseRateFetch(emptyDb, ecosBaseRateSource(secret), now, logPriceEvent),
  },
]) {
  test(`${name} that fails writes an error line the report counts, without the key or the URL`, async (t) => {
    // The sources put the key in the URL, and fetch's own errors can carry that URL.
    t.mock.method(globalThis, 'fetch', async (url: unknown) => {
      throw new Error(`failed: ${String(url)}`);
    });
    const printed = t.mock.method(console, 'log', () => undefined);
    assert.deepEqual(await run(), { complete: false });
    const lines = printed.mock.calls.map((call) => String(call.arguments[0]));
    printed.mock.restore();

    const line = lines.find((text) => text.includes(`"event":"${event}"`));
    assert.ok(line, lines.join('\n'));
    assert.ok(line.includes(errorText), line);
    assert.ok(!Number.isNaN(Date.parse(String((JSON.parse(line) as { time?: unknown }).time))));
    for (const text of lines) {
      assert.ok(!text.includes(secret), text);
      assert.ok(!text.includes('://'), text);
    }
  });
}
