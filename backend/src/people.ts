// The people the background jobs run for (#539, epic sirloinbh/project-standards#1321). A job has no signed-in user,
// so it needs a list: the owner plus every person the app has seen (`app_people`, filled on a person's first request).
import type { RequestHandler } from 'express';
import type { Pool } from 'pg';

import { currentUserId } from './user-scope.js';

type Queryable = Pick<Pool, 'query'>;

/** Writes the signed-in person to `app_people` once per process; a failed write is tried again on the next request. */
export function recordPersonOnFirstRequest(pool: Queryable): RequestHandler {
  const recorded = new Set<string>();
  return (_req, _res, next) => {
    const userId = currentUserId();
    if (userId === undefined || recorded.has(userId)) {
      next();
      return;
    }
    pool
      .query('INSERT INTO app_people (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING', [
        userId,
      ])
      .then(
        () => {
          recorded.add(userId);
          next();
        },
        (error: unknown) => next(error),
      );
  };
}

/**
 * Whom a job runs for. While the database role skips row-level security the rows of different people are not kept
 * apart, so a job for each person would see everyone's rows: it runs for the owner only (the same rule that lets only
 * the owner use the API). With an isolated role it is the owner and everyone in `app_people`, owner first.
 */
export async function listPeople(
  pool: Queryable,
  access: { ownerUserId: string; isolated: boolean },
): Promise<string[]> {
  if (!access.isolated) return [access.ownerUserId];
  const { rows } = await pool.query<{ user_id: string }>(
    'SELECT user_id FROM app_people ORDER BY first_seen_at, user_id',
  );
  return [access.ownerUserId, ...rows.map((row) => row.user_id)].filter(
    (id, index, all) => all.indexOf(id) === index,
  );
}
