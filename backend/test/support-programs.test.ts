import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Pool } from 'pg';

import {
  gov24Source,
  parseGov24List,
  ProgramSourceError,
  supportProgramsFromEnv,
} from '../src/ledger/support-programs.js';
import { fakeSupportPrograms } from '../src/ledger/support-programs-fake.js';
import { withApi } from './helpers.js';
import { must } from './must.js';

// #433 The program lookup: the route with a fake source, the parser, and the real source with a stubbed fetch (the
// real API is never called).

// The routes under test never touch the database.
const noPool = {} as Pool;

test('the lookup lists programs by name, trims and limits the answer', async () => {
  await withApi(
    noPool,
    async (api) => {
      const found = await api('/api/ledger/support/programs?q=pension');
      assert.equal(found.status, 200);
      const data = found.data as {
        source: string;
        programs: { name: string; url: string | null }[];
      };
      assert.equal(data.source, 'Fake');
      assert.deepEqual(
        data.programs.map((program) => program.name),
        ['Basic pension'],
      );
      assert.equal(must(data.programs[0]).url, 'https://example.com/programs/FAKE001');

      const none = await api('/api/ledger/support/programs?q=zzzz');
      assert.deepEqual((none.data as { programs: unknown[] }).programs, []);

      assert.equal((await api('/api/ledger/support/programs')).status, 400);
      assert.equal((await api('/api/ledger/support/programs?q=a')).status, 400);
      assert.equal((await api(`/api/ledger/support/programs?q=${'x'.repeat(51)}`)).status, 400);
    },
    { supportPrograms: fakeSupportPrograms() },
  );
});

test('without a key the lookup answers 503 and a failing source answers 502', async () => {
  await withApi(noPool, async (api) => {
    const off = await api('/api/ledger/support/programs?q=pension');
    assert.equal(off.status, 503);
    assert.match(String(off.data['error']), /not set up/);
  });
  await withApi(
    noPool,
    async (api) => {
      const failed = await api('/api/ledger/support/programs?q=pension');
      assert.equal(failed.status, 502);
      assert.match(String(failed.data['error']), /Could not connect/);
    },
    {
      supportPrograms: fakeSupportPrograms({
        failWith: new ProgramSourceError('Could not connect to the program service'),
      }),
    },
  );
});

const row = (extra: Record<string, unknown> = {}) => ({
  서비스ID: 'S1',
  서비스명: '  Basic   pension ',
  지원대상: 'Aged 65 or older',
  지원내용: 'Monthly payment',
  신청방법: 'Online',
  소관기관명: 'Ministry',
  상세조회URL: 'https://www.gov.kr/portal/service/serviceInfo/S1',
  ...extra,
});

test('the Gov24 list parser cleans text, keeps only https links and skips rows without a name', () => {
  const programs = parseGov24List(
    {
      data: [
        row(),
        row({ 서비스명: '', 서비스ID: 'S2' }),
        row({ 서비스ID: 'S3', 상세조회URL: 'javascript:alert(1)' }),
      ],
    },
    10,
  );
  assert.equal(programs.length, 2);
  assert.equal(must(programs[0]).name, 'Basic pension');
  assert.equal(must(programs[0]).url, 'https://www.gov.kr/portal/service/serviceInfo/S1');
  assert.equal(must(programs[1]).id, 'S3');
  assert.equal(must(programs[1]).url, null);
  assert.equal(parseGov24List({ data: [row(), row(), row()] }, 2).length, 2);
  assert.throws(() => parseGov24List({ nope: 1 }, 5), ProgramSourceError);
  assert.throws(() => parseGov24List(null, 5), ProgramSourceError);
});

test('the real source sends the key and the name filter, and never leaks the key in an error', async () => {
  const seen: string[] = [];
  const ok = gov24Source('SECRET-KEY', (async (url: string) => {
    seen.push(url);
    return new Response(JSON.stringify({ data: [row()] }));
  }) as unknown as typeof fetch);
  const programs = await ok.search('pension', 5);
  assert.equal(programs.length, 1);
  const url = new URL(must(seen[0]));
  assert.equal(url.hostname, 'api.odcloud.kr');
  assert.equal(url.searchParams.get('serviceKey'), 'SECRET-KEY');
  assert.equal(url.searchParams.get('cond[서비스명::LIKE]'), 'pension');

  const broken = gov24Source('SECRET-KEY', (async () => {
    throw new Error('connect ECONNREFUSED https://api.odcloud.kr/?serviceKey=SECRET-KEY');
  }) as unknown as typeof fetch);
  await assert.rejects(broken.search('pension', 5), (error: Error) => {
    assert.ok(error instanceof ProgramSourceError);
    assert.ok(!error.message.includes('SECRET-KEY'));
    return true;
  });
  const denied = gov24Source(
    'SECRET-KEY',
    (async () => new Response('no', { status: 401 })) as unknown as typeof fetch,
  );
  await assert.rejects(denied.search('pension', 5), /HTTP 401/);
  const html = gov24Source(
    'SECRET-KEY',
    (async () => new Response('<html>')) as unknown as typeof fetch,
  );
  await assert.rejects(html.search('pension', 5), /unexpected format/);
});

test('the real source exists only when the key is set', () => {
  assert.equal(supportProgramsFromEnv({}), undefined);
  assert.equal(supportProgramsFromEnv({ DATA_GO_KR_SERVICE_KEY: '  ' }), undefined);
  assert.equal(supportProgramsFromEnv({ DATA_GO_KR_SERVICE_KEY: 'k' })?.name, 'Gov24');
});
