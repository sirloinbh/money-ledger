# Household ledger, assets, and mock investing: frontend

The web app of [money-ledger](../README.md): React, Vite and TypeScript. This folder is an npm workspace of this repository, which is the only source and the only deploy repository (ADR-0022).

- `src/`: the screens, each with its tests beside it. `src/index.css` holds the styles and design tokens.
- The input rules shared with the API are imported from `shared/contract.ts`.
- Run from the repository root: `npm run dev -w frontend`, `npm run test -w frontend`, `npm run typecheck -w frontend`.
