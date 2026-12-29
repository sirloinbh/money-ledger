# Correct stale deploy and layout statements in the agent docs (#578)

- Issue: https://github.com/sirloinbh/money-ledger/issues/578
- Branch: `docs/578-stale-deploy-statements`

## Problem

`AGENTS.project.md` wins over `AGENTS.md`, and it said that a merge to `main` does not deploy. `deploy/autodeploy.sh` deploys `origin/main` every 2 minutes once CI passed, so an agent could merge a migration and skip the check after the deploy.

## Changes

- `AGENTS.project.md` and `skills/money-ledger-implementation/SKILL.md`: a merge deploys to production, and the deployed commit in `/api/health` is checked after every merge. The line about the subtree sync script is gone; the script no longer exists.
- `backend/README.md`, `frontend/README.md`: describe the workspace folders instead of subtree copies.
- `skills/money-ledger-foundation/SKILL.md`: the stylesheet is `frontend/src/index.css`.
- `shared/contract.ts` (header comment only, with its copy `backend/src/contract.ts`): one copy, for the backend; the frontend imports the shared file.
- Found while checking the "Done when" list: `docs/price-source.md` said that deployment is not connected; the keys come from AWS SSM. `docs/project-setup.md` section 4.1 describes the sub-repositories of another project, so a note says that this repository does not use them.
- `.claude/skills/` was synced with `npm run skills:sync`.

## Verification

- `npm run skills:check`, `npm run contract:check`, `npm run test:skills`, `npm run format:check`: pass.
- A search for the old statements (subtree, "does not trigger a deployment", `style.css`) in the agent docs, skills and READMEs finds only the note in `docs/project-setup.md` and the guide it covers.
- The skill-creator `quick_validate.py` is not installed on this PC, so it was not run; the skill headers did not change.
- No app tests were added: only docs and comments changed. The full `npm run check` was not run on this PC (memory limit); CI runs it.
