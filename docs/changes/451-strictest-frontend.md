# #451 Frontend app code under the strictest tsconfig preset (part 2)

The app-owned frontend files compile under `@sirloinbh/tsconfig/strictest.json`: `net-worth-history.tsx` (`ZoomRange` returns nothing when there is no saved day, instead of reading `days[0].date`) and `waterfall-model.test.ts` (`must(...)` instead of an unchecked index and a `!`). No behavior changes.

## Not done

- `frontend/src/lib/share-target.ts` is a managed file (project-standards `templates/share-target`) with six index-signature reads; it is fixed centrally in project-standards.
- The tsconfig switch itself (`strictestTsconfig: true` for money-ledger in `registry/projects.json`) follows in project-standards, then a sync PR extends the preset.
