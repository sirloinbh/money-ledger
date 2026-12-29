// #75 Source of truth for input schemas shared by the API and the screens.
// `npm run contract:sync` copies this file to backend/src/contract.ts; never edit the copy. The frontend imports this
// file directly (project-standards#784).
// The server validates with these schemas (400 with the same messages) and the screens validate with them
// before sending, so both report the same rules. Export only what both sides use (knip checks the copy).
// It uses zod/mini, the same zod with functions instead of chained methods: the browser then loads only the checks used
// here. The API's own schemas stay on zod/v4 and take these as fields, for example `z.optional(serviceDate)`.
import * as z from 'zod/mini';

/** #37 The kind of a category (and of an entry). */
export const categoryKind = z.enum(['income', 'expense'], {
  error: 'Choose income or expense as the kind',
});

const reservedNames = new Set(['uncategorized', '미분류']);

/** The longest category name; the screen's field stops here too. */
export const CATEGORY_NAME_MAX = 30;

/** #37 A category name: trimmed, NFC, 1 to 30 characters, not the reserved "Uncategorized". */
export const categoryName = z.string({ error: 'Enter a category name' }).check(
  z.trim(),
  // NFC: Hangul pasted in decomposed form (macOS) must match the composed name for the duplicate check.
  z.normalize('NFC'),
  z.minLength(1, 'Enter a category name'),
  z.maxLength(
    CATEGORY_NAME_MAX,
    `Enter a category name of ${CATEGORY_NAME_MAX} characters or fewer`,
  ),
  // #110 The monthly summary names spending with no category "Uncategorized" (formerly "미분류"), so a category
  // of that name would show as a second row nobody can tell apart. Case and spaces do not make it different.
  z.refine((value) => !reservedNames.has(value.replace(/\s+/g, '').toLowerCase()), {
    error: '"Uncategorized" is reserved for entries with no category; choose another name',
  }),
);

/**
 * #109 #186 The one won cap: ₩1 trillion. Every won amount a person enters (entries, budgets, fixed costs, asset
 * values, trades, prepaid uses, mock orders) and every computed position or valuation is at most this much. Low
 * enough that thousands of them still add up to an exact JS number (Number.MAX_SAFE_INTEGER is about 9 × 10^15).
 * The database CHECK constraints stay at 10^15 as a backstop.
 */
export const MAX_WON = 1_000_000_000_000;

/** #186 How the cap reads in messages: "Enter an amount of ₩1 trillion or less". */
export const MAX_WON_TEXT = '₩1 trillion';

/** #38 A YYYY-MM-DD date in the service calendar: a real date between 1900 and 2100 ("2026-02-30" is not one). */
export const serviceDate = z.string({ error: 'Enter the date as YYYY-MM-DD' }).check(
  z.regex(/^\d{4}-\d{2}-\d{2}$/, { error: 'Enter the date as YYYY-MM-DD', abort: true }),
  // PostgreSQL has no year 0, and far-off years are typos: keep dates in a range a ledger can mean.
  z.refine(
    (value) => {
      const year = Number(value.slice(0, 4));
      return year >= 1900 && year <= 2100;
    },
    { error: 'Enter a date between 1900 and 2100', abort: true },
  ),
  z.refine((value) => {
    const parsed = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  }, 'That date does not exist'),
);

/**
 * #449 The decimal limits of what a person types, in one place for the screens and the API: up to `whole` digits and,
 * when `fraction` is above 0, an optional fraction of up to `fraction` digits.
 */
function decimalPattern(whole: number, fraction: number) {
  return new RegExp(`^\\d{1,${whole}}${fraction > 0 ? `(\\.\\d{1,${fraction}})?` : ''}$`);
}

/** A quantity: numeric(20,8). */
export const QUANTITY_PATTERN = decimalPattern(12, 8);
/** A foreign-currency price or amount: numeric(20,4). */
export const FOREIGN_AMOUNT_PATTERN = decimalPattern(16, 4);
/** An exchange rate: numeric(12,4). */
export const FX_RATE_PATTERN = decimalPattern(8, 4);
/** A yearly rate in percent (0 to 100), with up to 4 decimals. */
export const RATE_PATTERN = decimalPattern(3, 4);
/** A won amount as digits only (the screens strip the thousands commas first). */
export const WON_DIGITS_PATTERN = decimalPattern(16, 0);
