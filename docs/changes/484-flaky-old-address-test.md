# Fix the flaky old-address test (#484)

`app.test.tsx` "the old address ... opens the Dashboard on that view" waited the default 1 second for the Dashboard heading and failed once on a slow CI runner (sync PR #481, first attempt). The first `findByRole` now waits up to 5 seconds. Part of #445.
