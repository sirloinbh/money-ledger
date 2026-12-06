# Compile app-owned code under the strictest TypeScript flags (#451)

The shared preset `@sirloinbh/tsconfig/strictest.json` turns on `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride`, `noFallthroughCasesInSwitch` and `noPropertyAccessFromIndexSignature`. This change makes the app-owned code compile under them, without `!`, `@ts-ignore`, `@ts-expect-error`, or new `as` casts, and without changing runtime behavior or money arithmetic.

| Area                                                      | Change                                                                                                                                                                            |
| --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Index-signature reads                                     | `.X` reads on `process.env`, response data and similar records are written as `['X']` (about 480 places).                                                                         |
| `backend/src/data/rows.ts` (new)                          | `onlyRow(rows)` for the single row of an INSERT/UPDATE ... RETURNING or an aggregate query, and `requireRow(row)` for a row read back after a write. Both throw when missing.     |
| Backend production code                                   | `rows[0]` of such queries uses `onlyRow`; other array reads use a real check (`if (!x) continue`), `?? default`, or a narrowing early return.                                     |
| Optional properties                                       | App-owned option and config types that are fed `undefined` on purpose now say `prop?: T \| undefined` (`AppOptions`, `PriceSources`, `KakaoConfig`, loan `SaveBody`, and others). |
| `FullPriceSources` (new type)                             | The fake price sources return every source, so `Required<PriceSources>` is replaced by an explicit type.                                                                          |
| `backend/test/must.ts`, `frontend/src/test/must.ts` (new) | `must(value)` throws a clear error on `undefined` or `null`, and `absent(name)` is a destructuring default (`const [row = absent('row')] = rows`). Tests use them instead of `!`. |
| Frontend                                                  | `override` on `ChartBoundary` members, checked array reads, and optional props passed only when present.                                                                          |

## Verification

- `tsc -p tsconfig.strict-local.json` (backend and frontend, an untracked local helper that extends `tsconfig.check.json` with the preset): no app-owned errors except the lines listed below.
- Default typechecks (`backend/tsconfig.check.json`, `frontend/tsconfig.json`), eslint (`--max-warnings 0`) and prettier pass.
- Backend unit tests (`test/*.test.ts`, database tests skipped without `TEST_DATABASE_URL`) and the whole frontend vitest suite pass.

## Not in this PR

- The preset cannot be extended yet: the tsconfig files are managed centrally (`.standards/manifest.json`). When the central tsconfig adopts the preset, only the managed errors below remain.
- Errors inside managed files remain (backend `src/standard/**` and `test/standard*`, frontend managed libraries and `components/ui/**`). They are fixed in `project-standards`.
- App-owned lines that depend on managed types and so still error: `backend/src/ai-tools.ts` (the `ToolInput` type), `backend/src/app.ts` (`apiRateLimit` and the request-log handler types), `backend/src/server.ts` and `backend/test/sign-in.test.ts` (the `auth` request type with `headers.cookie`).
