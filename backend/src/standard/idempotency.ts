// Managed file. Edit it in sirloinbh/project-standards templates/idempotency/backend/src/standard/
// Shared Idempotency-Key for create routes (#1466): a double tap, a retry after a lost answer or a replayed offline
// write returns the first response instead of adding a second record. The client makes one `crypto.randomUUID()` when
// the person presses Save and sends it as the `Idempotency-Key` header on every try of that save. This file imports
// only types and `node:crypto`, so the central repository tests it with a fake. Docs: docs/idempotency.md in
// project-standards.
//
//   await db.query(IDEMPOTENCY_SQL);                                  // the app's next migration
//   app.use('/api', auth);                                            // req.user is set by the shared sign-in
//   router.post('/entries', idempotent(pool), createEntry);           // after express.json(), before the handler
//   schedulePurge(pool);                                              // once in server.ts: deletes expired keys every few hours
import { createHash } from 'node:crypto';

import type { NextFunction, Request, Response } from 'express';

/** What `new Pool()` of `pg` offers, so a test can pass a fake. */
export type IdempotencyDb = {
  query: (text: string, values?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>;
};

export type IdempotencyOptions = {
  /** Methods the middleware guards; the others pass through. Default `['POST']`: a PUT or DELETE by id is idempotent already. */
  methods?: readonly string[];
  /** How long a stored answer is kept, in seconds. Default one day. */
  ttlSeconds?: number;
  /** Refuse (400) a guarded request that has no key. Default false: without a key the route behaves as before. */
  required?: boolean;
};

/** The `idempotency_keys` table. Put it in the app's own next migration; it is safe to run twice. */
export const IDEMPOTENCY_SQL = `CREATE TABLE IF NOT EXISTS idempotency_keys (
  user_id text NOT NULL,
  scope text NOT NULL,
  key text NOT NULL,
  request_hash text NOT NULL,
  status integer,
  body jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  PRIMARY KEY (user_id, scope, key)
);
CREATE INDEX IF NOT EXISTS idempotency_keys_expires_idx ON idempotency_keys (expires_at);`;

export const IDEMPOTENCY_HEADER = 'Idempotency-Key';
export const DEFAULT_TTL_SECONDS = 24 * 60 * 60;
/** A claim without an answer older than this is taken to be from a crashed request and can be claimed again. */
export const STALE_CLAIM_SECONDS = 60;

const KEY_PATTERN = /^[A-Za-z0-9._:-]{8,128}$/;

export const KEY_MESSAGE =
  'Idempotency-Key must be 8 to 128 characters: letters, digits and . _ : -';
export const MISMATCH_MESSAGE = 'This Idempotency-Key was already used with a different request';
export const RUNNING_MESSAGE = 'The first request with this Idempotency-Key is still running';

/** The signed-in user (set on `req.user` by the shared sign-in), or `anonymous` when the API runs without sign-in. */
function userOf(req: Request): string {
  const user: unknown = (req as { user?: unknown }).user;
  return typeof user === 'object' && user !== null && 'id' in user && typeof user.id === 'string'
    ? user.id
    : 'anonymous';
}

/** The route as the client called it, without the query string: one key may be used on one route only. */
const scopeOf = (req: Request) => `${req.method} ${req.originalUrl.split('?')[0]}`;

/** A stable text of the body, so the same request body always has the same hash. */
function hashOf(body: unknown): string {
  return createHash('sha256')
    .update(JSON.stringify(body ?? null))
    .digest('hex');
}

/** Deletes the stored answers that have expired. Call it from the nightly job; the table stays small. */
export async function purgeExpiredKeys(db: IdempotencyDb): Promise<void> {
  await db.query('DELETE FROM idempotency_keys WHERE expires_at < now()');
}

/**
 * Deletes the expired answers once now and then every `everyMs` (default 6 hours). Call it once from server.ts. The
 * timer never keeps the process alive, a failed purge goes to `onError` (default: a console warning) and the next run
 * tries again. Returns a function that stops the timer.
 */
export function schedulePurge(
  db: IdempotencyDb,
  options: { everyMs?: number; onError?: (error: unknown) => void } = {},
): () => void {
  const onError =
    options.onError ??
    ((error: unknown) => console.warn('idempotency_keys purge failed', error instanceof Error ? error.message : error));
  const run = () => {
    purgeExpiredKeys(db).catch(onError);
  };
  run();
  const timer = setInterval(run, options.everyMs ?? 6 * 60 * 60 * 1000);
  timer.unref();
  return () => clearInterval(timer);
}

/**
 * Express middleware for create routes. Without the header the request runs as before (unless `required`). With it,
 * the first request runs and its answer (2xx only) is stored for the user, route and key; a repeat gets that answer
 * again with `Idempotent-Replay: true`, the same key with another body gets 422, and a repeat while the first
 * request still runs gets 409. An answer that is not 2xx is not kept, so the client can fix the request and retry.
 * A client that disconnects does not stop the handler, so the key stays claimed until the handler answers (#1775).
 */
export function idempotent(db: IdempotencyDb, options: IdempotencyOptions = {}) {
  const methods = options.methods ?? ['POST'];
  const ttl = options.ttlSeconds ?? DEFAULT_TTL_SECONDS;
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!methods.includes(req.method)) return next();
      const key = req.get(IDEMPOTENCY_HEADER);
      if (key === undefined) {
        if (!options.required) return next();
        res.status(400).json({ error: `${IDEMPOTENCY_HEADER} header is required` });
        return;
      }
      if (!KEY_PATTERN.test(key)) {
        res.status(400).json({ error: KEY_MESSAGE });
        return;
      }
      const id = [userOf(req), scopeOf(req), key];
      const hash = hashOf(req.body);

      // A new claim, or a claim taken over from an expired answer or a crashed request.
      const claim = await db.query(
        `INSERT INTO idempotency_keys (user_id, scope, key, request_hash, expires_at)
         VALUES ($1, $2, $3, $4, now() + make_interval(secs => $5))
         ON CONFLICT (user_id, scope, key) DO UPDATE
           SET request_hash = EXCLUDED.request_hash, status = NULL, body = NULL,
               created_at = now(), expires_at = EXCLUDED.expires_at
           WHERE idempotency_keys.expires_at < now()
              OR (idempotency_keys.status IS NULL
                  AND idempotency_keys.created_at < now() - make_interval(secs => $6))
         RETURNING key`,
        [...id, hash, ttl, STALE_CLAIM_SECONDS],
      );
      if (claim.rows.length === 0) {
        const { rows } = await db.query(
          'SELECT request_hash, status, body FROM idempotency_keys WHERE user_id = $1 AND scope = $2 AND key = $3',
          id,
        );
        const found = rows[0];
        if (found === undefined || found['request_hash'] !== hash) {
          // A missing row means the first request gave up a moment ago: ask the client to try again.
          const mismatch = found !== undefined;
          res
            .status(mismatch ? 422 : 409)
            .json({ error: mismatch ? MISMATCH_MESSAGE : RUNNING_MESSAGE });
          return;
        }
        if (typeof found['status'] !== 'number') {
          res.setHeader('Retry-After', '1');
          res.status(409).json({ error: RUNNING_MESSAGE });
          return;
        }
        res.setHeader('Idempotent-Replay', 'true');
        res.status(found['status']);
        if (found['body'] === null || found['body'] === undefined) res.end();
        else res.json(found['body']);
        return;
      }

      // This request owns the key. Store a 2xx answer before it is sent, and give the key back for any other.
      let settled = false;
      const release = () => db.query(
        'DELETE FROM idempotency_keys WHERE user_id = $1 AND scope = $2 AND key = $3',
        id,
      );
      const store = (status: number, body: unknown) =>
        db.query(
          'UPDATE idempotency_keys SET status = $4, body = $5::jsonb WHERE user_id = $1 AND scope = $2 AND key = $3',
          [...id, status, body === undefined ? null : JSON.stringify(body)],
        );
      const settle = (status: number, body: unknown) => {
        if (settled) return Promise.resolve();
        settled = true;
        const kept = status >= 200 && status < 300;
        return (kept ? store(status, body) : release()).then(
          () => undefined,
          (error: unknown) =>
            console.warn(
              `idempotency_keys ${kept ? 'store' : 'release'} failed`,
              error instanceof Error ? error.message : error,
            ),
        );
      };
      const send = res.json.bind(res);
      res.json = (body: unknown) => {
        void settle(res.statusCode, body).then(() => send(body));
        return res;
      };
      // An answer without a JSON body (204, or a plain end). `end` is wrapped instead of listening to 'finish', which
      // never comes once the client is gone. 'close' alone settles nothing: Express does not cancel the handler, so its
      // write can still commit. A handler that never answers leaves the claim to STALE_CLAIM_SECONDS.
      const end = res.end.bind(res) as (...args: unknown[]) => Response;
      res.end = ((...args: unknown[]) => {
        void settle(res.statusCode, undefined);
        return end(...args);
      }) as typeof res.end;
      next();
    } catch (cause) {
      next(cause);
    }
  };
}
