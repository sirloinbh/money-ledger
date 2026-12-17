import type { RequestHandler } from 'express';
import type { Pool } from 'pg';

import { currentUserId } from '../user-scope.js';

// #444 The categories every person starts with. Migrations 002, 059, 060 and 063 seeded them for the owner; a person
// who signs in later gets the same list on their first request. The names are stored in Korean like the other
// defaults (the screen shows the English words in the comments).
export const defaultCategories: readonly (readonly ['income' | 'expense', string])[] = [
  ['expense', '\uC2DD\uBE44'], // Food
  ['expense', '\uAD50\uD1B5'], // Transport
  ['expense', '\uC8FC\uAC70'], // Housing
  ['expense', '\uD1B5\uC2E0'], // Telecom
  ['expense', '\uC0DD\uD65C'], // Living
  ['expense', '\uC758\uB8CC'], // Medical
  ['expense', '\uC5EC\uAC00'], // Leisure
  ['expense', '\uAE30\uD0C0'], // Other
  ['income', '\uAE09\uC5EC'], // Salary
  ['income', '\uBD80\uC218\uC785'], // Side income
  ['income', '\uAE30\uD0C0'], // Other
  ['income', '\uC138\uAE08 \uD658\uAE09'], // Tax refund
  ['expense', '\uB0A9\uBD80 \uC138\uAE08'], // Tax paid
  ['expense', '\uB300\uCD9C\uC774\uC790'], // Loan interest
  ['income', '\uC815\uBD80\uC9C0\uC6D0\uAE08'], // Government support
];

/**
 * Gives the current user the default categories when they have none. Only an empty list is filled, so a renamed or
 * hidden default never comes back. Under row-level security the check sees the user's own rows only; a role that skips
 * it sees everyone's, so it never adds to the owner's list (only the owner reaches the API then).
 */
export async function seedDefaultCategories(pool: Pick<Pool, 'query'>) {
  await pool.query(
    `INSERT INTO ledger_categories (kind, name)
     SELECT kind, name FROM unnest($1::text[], $2::text[]) AS defaults (kind, name)
     WHERE NOT EXISTS (SELECT 1 FROM ledger_categories)
     ON CONFLICT (user_id, kind, name) DO NOTHING`,
    [defaultCategories.map(([kind]) => kind), defaultCategories.map(([, name]) => name)],
  );
}

/** Seeds once per person and process, right after the sign-in; a failed seed is tried again on the next request. */
export function seedCategoriesOnFirstRequest(pool: Pick<Pool, 'query'>): RequestHandler {
  const seeded = new Set<string>();
  return (_req, _res, next) => {
    const userId = currentUserId();
    if (userId === undefined || seeded.has(userId)) {
      next();
      return;
    }
    seedDefaultCategories(pool).then(
      () => {
        seeded.add(userId);
        next();
      },
      (error: unknown) => next(error),
    );
  };
}
