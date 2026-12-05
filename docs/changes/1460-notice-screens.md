# project-standards#1460 Message states through the shared Notice

Part of sirloinbh/project-standards#1460 (follows sirloinbh/study-log#633).

## Changes

- `frontend/src/lib/notice-of.ts`: `noticeOf(text, kind)` turns a screen's own message string into a Notice value.
- `security-search.tsx`: the quote error uses `Notice` (the retry button stays beside it).
- `support-programs.tsx`: "Searching", the lookup error and "No programs found" are one `Notice` value instead of three paragraphs.
- `support-programs.test.tsx`: the error assertion finds the message by its text, because Notice keeps an empty alert in the page.

## Left as they are

- Most of the app's screens were already on `Notice` (`notice.notice` in the entry, payslip, year-end, support and similar screens).
- Loading placeholders (`Loading the ...`), the order book and chart states, `entry-filters` (a field error tied by `aria-describedby`), `sign-in`, the page header connection status, the Level screens (managed files) and `backup-section` (a managed component).

## Verification

- Format, lint, typecheck pass; the changed screens' tests pass. CI runs the full suite.
