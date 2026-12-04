# Menu pages fit the phone width (#443)

Part of project-standards#1314. A one-off probe opened every menu page at 375x812 on a touch screen in CI (the `mobile` project is not on yet): none of the 9 pages makes the document scroll sideways. The wide elements it found sit inside scroll containers on purpose (tab strips, tables).

- `e2e/menu-pages.spec.ts` keeps that true: it opens each menu page and fails when the page is wider than the viewport (`support/overflow.ts`). It runs in the desktop project now and in the `mobile` project once `features.mobileE2e` is on.
- No app code needed a fix. The 320 px top bar overflow is in design-system 1.2.2 and comes with the pin.
- `features.mobileE2e` stays off until the 1.2.2 pin reaches this repo (central switch).
