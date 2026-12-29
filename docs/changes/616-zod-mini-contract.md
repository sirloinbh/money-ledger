# Load only the used parts of zod in the browser (#616)

## Problem

CI allows 432 KiB (gzip) of JavaScript in total, and `main` was about 1 KiB below it, so a pull request with one small dialog (#610) failed. The entry chunk carried all of zod for the three schemas of `shared/contract.ts`, because the chained zod API cannot be split by the bundler.

## Change

- `shared/contract.ts` uses `zod/mini`: the same installed package and the same checks, written as functions. No package is added or updated. The rules and the messages are unchanged.
- The API's own schemas stay on `zod/v4` and take the shared ones as fields: `z.optional(serviceDate)` instead of `serviceDate.optional()`.
- `backend/src/ai-tools.ts` puts a `zod/v4` string with the date pattern in front of the shared date. The AI tool list describes its inputs as JSON Schema, and a `zod/mini` schema inside a `zod/v4` object cannot be described that way (CI found it). `docs/openapi.json` is generated another way and comes out identical.
- The category field reads its length limit from the new `CATEGORY_NAME_MAX`, as a `zod/mini` schema has no `maxLength` property.

| Bundle (gzip)    | Before    | After     | Budget  |
| ---------------- | --------- | --------- | ------- |
| Entry chunk      | 214.5 KiB | 198.1 KiB | 223 KiB |
| JavaScript total | 431.6 KiB | 415.2 KiB | 432 KiB |

"Before" is a local build of #585, which differs from `main` by a few lines only.

## Rule for new schemas

Keep `shared/contract.ts` on `zod/mini`. One runtime import of `zod/v4` in the frontend brings the 16 KiB back; `import type` is free.
