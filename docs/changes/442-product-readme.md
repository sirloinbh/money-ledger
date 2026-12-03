# Rewrite the README as a product page (#442)

- Issue: [#442](https://github.com/sirloinbh/money-ledger/issues/442)
- Branch: `docs/442-product-readme`
- Parent: [project-standards#1303](https://github.com/sirloinbh/project-standards/issues/1303)

## Purpose

The README opened with development procedure, versions and command tables, had no product description, and still said there was no login. It now follows the shared app README outline ([project-standards docs/conventions/readme.md](https://github.com/sirloinbh/project-standards/blob/main/docs/conventions/readme.md)).

## Change

- `README.md`: title and summary, what and why, screenshots, demo, features, architecture, technical highlights and run. Production sign-in is the shared owner-only sign-in (shared-auth).
- The agent procedure, command tables and verification notes are not repeated here; they belong to `CONTRIBUTING.md` and `AGENTS.md`, which are centrally managed and not edited in this PR.

## Notes

- Screenshots arrive with project-standards#1304.
- `CONTRIBUTING.md` is linked from Run; it is added by a central sync PR.

## Checks

- Docs only. `README.md` is formatted with the app's Prettier.
- Mock trading is no longer described as part of this app (moved to its own app, project-standards#1226).
