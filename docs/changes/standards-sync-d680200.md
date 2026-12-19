# Central standards sync d680200: refresh the lockfile

The sync raised `eslint-plugin-jsx-a11y-x` to 0.2.1 in `package.json`, but the lockfile still pinned 0.2.0, so `npm ci` failed.

## Change

- `package-lock.json`: regenerated with `npm install --ignore-scripts --package-lock-only`.

## Checks

- Local run: lockfile only. CI runs the full checks.
