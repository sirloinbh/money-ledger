// The first AI tool of Money Ledger (project-standards#711, ADR-0017). shared-ai lists and calls it over
// /internal/tools; standard/tools.ts checks the signed call, the scope, and writes the audit row.
import type { Pool } from 'pg';
import { z } from 'zod/v4';

import { serviceDate } from './contract.js';
import { listEntries } from './ledger/entries.js';
import { serviceDate as today } from './standard/http.js';
import { defineTool } from './standard/tools.js';
import { todaySummary } from './today-summary.js';

type Db = Pick<Pool, 'query'>;

// A tool reads at most a year of entries, and at most one page (the list route's page size), so one call cannot
// return the whole ledger.
const MAX_DAYS = 366;
const MAX_LIMIT = 100;
// The tool list describes each input as JSON Schema, which a zod/mini schema (the shared contract) cannot do by itself:
// the string in front carries the description, and the shared rule still decides (#616).
const date = z
  .string({ error: 'Enter the date as YYYY-MM-DD' })
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter the date as YYYY-MM-DD')
  .pipe(serviceDate);
const listInput = z
  .object({
    from: date,
    to: date,
    kind: z.enum(['income', 'expense']).optional(),
    limit: z.number().int().min(1).max(MAX_LIMIT).default(50),
  })
  .refine((input) => input.from <= input.to, 'The start date is after the end date')
  .refine(
    (input) => (Date.parse(input.to) - Date.parse(input.from)) / 86_400_000 <= MAX_DAYS,
    `List at most ${MAX_DAYS} days at a time`,
  );

export const tools = [
  defineTool({
    name: 'today_summary',
    description:
      "Today's figures of this app for the home screen: a headline, up to 4 label/value pairs, whether anything was recorded, and the app path to open. Counts and totals only; no memos or merchants.",
    input: z.object({ date: z.iso.date().optional() }),
    access: 'read',
    action: 'read',
    entity: 'summary',
    run: async ({ date: day }, { db }: { db: Db }) => ({
      result: await todaySummary(db, day ?? today()),
    }),
  }),
  defineTool({
    name: 'list_entries',
    description:
      'List the income and expense entries between two dates (YYYY-MM-DD, at most 366 days), newest first: date, kind, amount in won, category, merchant and memo. `limit` is the page size (default 50, at most 100); `total` counts every matching entry.',
    input: listInput,
    access: 'read',
    action: 'read',
    entity: 'ledger_entry',
    run: async ({ from, to, kind, limit }, { db }: { db: Db }) => {
      const { entries, total } = await listEntries(db, { from, to, kind, page: 1, size: limit });
      return { result: { entries, total } };
    },
  }),
];
