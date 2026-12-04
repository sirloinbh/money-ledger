# Lazy-load the pages (#450)

Part of the "Raise the engineering level" epic (project-standards#1329). Dashboard, Ledger, Portfolio, Goals, Mock trading, Reports, Level and the Settings cards are separate chunks now; the start page stays in the entry bundle.

- `frontend/src/lib/lazy-page.tsx`: `lazyPage(load)` wraps `React.lazy`; after `preload()` has run the page renders at once.
- `frontend/src/pages.tsx`: the lazy pages and `preloadPages()`. `app.tsx` calls it when the browser is idle (a 2 s timer where `requestIdleCallback` is missing) and shows a loading skeleton inside `Suspense` meanwhile.
- The tests that open pages through the app preload the chunks once.
- Entry bundle: 668 kB (207 kB gzip) after; about 250 kB of page code (Ledger 93 kB, Mock trading 52 kB, Portfolio 46 kB, Level 41 kB and the smaller pages) moved into separate chunks. The chart library was already lazy.
- Not done: a retry UI for a chunk that fails to load (the next navigation imports it again).
