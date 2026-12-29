# Household ledger, assets, and mock investing: backend

The API of [money-ledger](../README.md): Express, pg and Zod on PostgreSQL 17. This folder is an npm workspace of this repository, which is the only source and the only deploy repository (ADR-0022).

- `src/`: the server. `src/contract.ts` is a copy of `shared/contract.ts`: edit the source and run `npm run contract:sync`.
- `test/`: unit and database tests. The database tests need `TEST_DATABASE_URL` and are skipped without it.
- Run from the repository root: `npm run dev -w backend`, `npm run test -w backend`, `npm run typecheck -w backend`.
- The database migrations are in [database/](../database/README.md).
