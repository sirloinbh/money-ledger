# #444 Stage 3: category names are unique per person, new people get the default categories

- Issue: https://github.com/sirloinbh/money-ledger/issues/444 (epic sirloinbh/project-standards#1321)
- Branch: `feat/444-category-names-per-user`

## Purpose

Stage 2 left `ledger_categories (kind, name)` unique across everyone, so a name another person already used was refused, and a new person had no categories at all. This stage makes the name unique per person and gives each new person the default list.

## Changes

- `database/migrations/069_category_names_per_user.sql`: the unique key `(kind, name)` (found by its columns) is replaced by `ledger_categories_user_kind_name_key UNIQUE (user_id, kind, name)`. It only widens what is allowed: no row is read, changed or deleted. Safe to run again. CI applies every file twice (psql, then the runner), so 059, 060 and 063, which named `ON CONFLICT (kind, name)`, now say `ON CONFLICT DO NOTHING` (same result, any unique key). Their recorded checksums change, see "Before the merge".
- `backend/src/ledger/default-categories.ts`: `defaultCategories` (the 15 names that migrations 002, 059, 060 and 063 seed for the owner), `seedDefaultCategories` (inserts them for the current user only when that user has none, so a renamed or hidden default never comes back) and `seedCategoriesOnFirstRequest` (once per person and process, right after the sign-in; a failed seed is retried on the next request). Registered in `app.ts` only when the sign-in is on.
- `backend/src/user-scope.ts`: `runAsUser`, used by the new unit test.
- Tests: `default-categories.test.ts` (once per person, retry after a failure); `user-scope.integration.test.ts` (on a real non-superuser role: a new person gets the defaults, cannot repeat a name, may use a name another person has, a renamed default does not come back, the migration runs twice; user B's list and backup hold only B's defaults and B's own category).

## Before the merge

The runner refuses a file whose checksum differs from the recorded one, so the three recorded checksums must be updated on the server first, in one transaction (a production write: the user's OK through the coordinator):

| File                                  | Old checksum                                                       | New checksum                                                       |
| ------------------------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------ |
| `059_tax_settlements.sql`             | `c9d59c98fa4d0843f4963f0f9d3669e524658257f91d3b92c6e12fa3729f68df` | `8bfef7e881a81a3f2eddc0ba9b5f8510b2d5058652eef4f2f5eff6886b55392c` |
| `060_loans.sql`                       | `0f3adb56681d7a28db5b991e185f006402e2901f84f9451abd52b15b98003b26` | `766f585320d16f0385de01886fd9e4a5a33aff7853ea275aad54853ba12a42f8` |
| `063_government_support_category.sql` | `0451965e0550455be55d525ae5de0b439ea4f5dc0485bf41ccdd0fde3c4d2a51` | `c8c6c04cca2b0ef7922770a279417dc5cdadac503db9bfcd215ae3b01b71a2d0` |

`UPDATE schema_migrations SET checksum = <new> WHERE name = <name> AND checksum = <old>` (3 rows; the old values were read from production and match). To undo, swap old and new.

The migration changes a constraint on live data and adds no row. A fresh dump as `ubuntu` first (never sudo, project-standards#1679), size checked. Roll back by `ALTER TABLE ledger_categories DROP CONSTRAINT ledger_categories_user_kind_name_key; ALTER TABLE ledger_categories ADD CONSTRAINT ledger_categories_kind_name_key UNIQUE (kind, name);` (works while only the owner has categories).

## Not done (still open on #444)

- Jobs per person (price snapshots, fixed costs, reports and net worth, budget alerts, daily pick, day trade, long hold, daily summary) and the Kakao connection stay the owner's.
- Per-user restore: waits for the shared template of project-standards#1631.
- The non-owner database role: user step.

## Verification

- Local Postgres 17 (template database migrated through 069): `user-scope.integration.test.ts`, `categories`, `budgets`, `fixed-costs`, `loans` and `migrations` integration tests, and `default-categories.test.ts`: all pass.
- `tsc -p tsconfig.check.json`, eslint `--max-warnings 0`, prettier: clean. CI runs the rest.
