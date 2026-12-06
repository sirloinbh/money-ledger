import { Router } from 'express';
import { z } from 'zod/v4';

import { HttpError } from '../standard/http.js';

// #433 Government support program lookup. It lists public programs (name, target, support content, how to apply,
// agency, link) from the Gov24 public service data on data.go.kr (docs/research/government-support-sources.md). It
// cannot tell whether the owner qualifies or was paid: the data describes programs, not people.
//
// The source is an interface: tests use the fake in support-programs-fake.ts and never call the network. The real
// source needs the owner's data.go.kr service key (DATA_GO_KR_SERVICE_KEY, kept in the server environment, never in
// the repo); without it the route answers 503. The request and response shapes follow the provider's public page and
// have NOT been checked against a live call yet (no key); the parser is tolerant and a wrong shape is a plain error.

/** One program as the screen shows it. Every text is trimmed and limited in length. */
export type SupportProgram = {
  id: string;
  name: string;
  target: string;
  content: string;
  apply: string;
  agency: string;
  /** The official page of the program; only an https address is kept. */
  url: string | null;
};

export type SupportProgramSource = {
  readonly name: string;
  /** Programs whose name contains `query`, at most `limit`. Throws ProgramSourceError on a failed request. */
  search(query: string, limit: number): Promise<SupportProgram[]>;
};

/** A failed request. The message is plain text and never holds the URL or the key. */
export class ProgramSourceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ProgramSourceError';
  }
}

const maxText = 500;
const clean = (value: unknown, max = maxText) =>
  typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '';
const httpsOnly = (value: unknown) => {
  const text = clean(value, 300);
  try {
    return new URL(text).protocol === 'https:' ? text : null;
  } catch {
    return null;
  }
};

// The provider's field names are Korean. They are written as escapes so the source stays ASCII.
const field = {
  id: '서비스ID', // service ID
  name: '서비스명', // service name
  target: '지원대상', // support target
  content: '지원내용', // support content
  apply: '신청방법', // how to apply
  agency: '소관기관명', // responsible agency
  url: '상세조회URL', // detail page URL
} as const;

/** The programs in one Gov24 `serviceList` answer; a wrong shape is an error, a row without a name is skipped. */
export function parseGov24List(body: unknown, limit: number): SupportProgram[] {
  const rows = (body as { data?: unknown } | null)?.data;
  if (!Array.isArray(rows))
    throw new ProgramSourceError('The program list has an unexpected format');
  const programs: SupportProgram[] = [];
  for (const row of rows as Record<string, unknown>[]) {
    const name = clean(row?.[field.name], 200);
    if (!name) continue;
    programs.push({
      id: clean(row[field.id], 50),
      name,
      target: clean(row[field.target]),
      content: clean(row[field.content]),
      apply: clean(row[field.apply]),
      agency: clean(row[field.agency], 100),
      url: httpsOnly(row[field.url]),
    });
    if (programs.length >= limit) break;
  }
  return programs;
}

const listUrl = 'https://api.odcloud.kr/api/gov24/v3/serviceList';

/** The real source. `fetchImpl` is injectable so tests never touch the network. */
export function gov24Source(
  serviceKey: string,
  fetchImpl: typeof fetch = fetch,
): SupportProgramSource {
  return {
    name: 'Gov24',
    async search(query, limit) {
      const params = new URLSearchParams({
        page: '1',
        perPage: String(Math.min(limit * 3, 100)),
        returnType: 'JSON',
        serviceKey,
      });
      params.set(`cond[${field.name}::LIKE]`, query);
      let response: Response;
      try {
        response = await fetchImpl(`${listUrl}?${params.toString()}`, {
          signal: AbortSignal.timeout(15_000),
        });
      } catch {
        throw new ProgramSourceError('Could not connect to the program service');
      }
      if (!response.ok)
        throw new ProgramSourceError(
          `The program service answered an error (HTTP ${response.status})`,
        );
      let body: unknown;
      try {
        body = await response.json();
      } catch {
        throw new ProgramSourceError('The program list has an unexpected format');
      }
      return parseGov24List(body, limit);
    },
  };
}

/** The real source when the key is set, otherwise none (the lookup then says it is not set up). */
export function supportProgramsFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): SupportProgramSource | undefined {
  const key = env['DATA_GO_KR_SERVICE_KEY']?.trim();
  return key ? gov24Source(key) : undefined;
}

export const programsQuery = z.object(
  {
    q: z
      .string({ error: 'Enter a program name to search' })
      .trim()
      .min(2, 'Enter at least 2 characters')
      .max(50, 'Enter 50 characters or fewer'),
  },
  { error: 'The query is not valid' },
);

const resultLimit = 20;

export function supportProgramsRouter(source: SupportProgramSource | undefined) {
  const router = Router();

  router.get('/', async (req, res) => {
    const query = programsQuery.parse(req.query);
    if (!source)
      throw new HttpError(503, 'The program lookup is not set up: the data.go.kr key is missing');
    try {
      res.json({ source: source.name, programs: await source.search(query.q, resultLimit) });
    } catch (error) {
      if (error instanceof ProgramSourceError)
        throw new HttpError(502, `${error.message}. Try again later`);
      throw error;
    }
  });

  return router;
}
