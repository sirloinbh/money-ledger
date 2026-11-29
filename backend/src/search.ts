import { Router } from 'express';
import type { Pool } from 'pg';
import { z } from 'zod/v4';

// #403: the top bar search over this app's records (project-standards docs/directory-rules.md, "Content search").
// `GET /api/search?q=` answers { results } with at most 20 records, newest first: ledger entries, assets and
// savings goals. A record matches when every word of the query appears, ignoring case, in its text. Mock trading
// is left out because that page is being removed (#382).

const MAX_RESULTS = 20;
const MAX_QUERY_LENGTH = 100;
const MAX_TITLE_LENGTH = 80;

const queryMessage = 'Search term must be 1 to 100 characters';
export const searchQuery = z.strictObject(
  {
    q: z
      .string({ error: queryMessage })
      .trim()
      .refine((value) => value.length >= 1 && value.length <= MAX_QUERY_LENGTH, queryMessage)
      .refine(
        (value) => !value.includes('\0'),
        'Search term contains a character that is not allowed',
      ),
  },
  {
    error: (issue) =>
      issue.code === 'unrecognized_keys'
        ? 'The search request contains an unknown filter'
        : queryMessage,
  },
);

/** One ILIKE pattern per word; a backslash, % and _ in a word match literally. */
export const wordPatterns = (query: string) =>
  query
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => `%${word.replace(/[\\%_]/g, '\\$&')}%`);

// Each branch: a sort time, a title, the screen path, a snippet and the text the words are looked up in.
const BRANCHES = `
  SELECT e.entry_date::timestamptz AS recorded, 'e' || e.id AS key,
         coalesce(nullif(e.merchant, ''), nullif(e.memo, ''), c.name, 'Entry') AS title,
         '/ledger?from=' || e.entry_date || '&to=' || e.entry_date AS path,
         e.entry_date || ' · ' || CASE e.kind WHEN 'income' THEN 'Income' WHEN 'transfer' THEN 'Transfer' ELSE 'Expense' END
           || ' · ₩' || to_char(e.amount, 'FM999,999,999,999,999,999') AS snippet,
         concat_ws(' ', e.merchant, e.memo, c.name) AS haystack
    FROM ledger_entries e LEFT JOIN ledger_categories c ON c.id = e.category_id
  UNION ALL
  SELECT updated_at, 'a' || id, name, '/portfolio', 'Asset · ' || asset_type,
         concat_ws(' ', name, memo)
    FROM portfolio_assets
  UNION ALL
  SELECT updated_at, 'g' || id, name, '/goals', 'Savings goal', name
    FROM savings_goals`;

type Row = { title: string; path: string; snippet: string };

export function searchRouter(pool: Pool) {
  const router = Router();
  router.get('/', async (req, res) => {
    const { q } = searchQuery.parse(req.query);
    const { rows } = await pool.query<Row>(
      `SELECT title, path, snippet FROM (${BRANCHES}) AS records
        WHERE haystack ILIKE ALL ($1::text[])
        ORDER BY recorded DESC, key DESC LIMIT ${MAX_RESULTS}`,
      [wordPatterns(q)],
    );
    res.json({
      results: rows.map((row) => ({
        title:
          row.title.length > MAX_TITLE_LENGTH
            ? `${row.title.slice(0, MAX_TITLE_LENGTH - 1)}…`
            : row.title,
        href: row.path,
        kind: 'content',
        snippet: row.snippet,
      })),
    });
  });
  return router;
}
