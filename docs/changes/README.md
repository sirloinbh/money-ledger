# Change records

For each issue, create `<issue-number>-<slug>.md` and record the purpose, the changes, the real verification commands with pass/fail/skip, and the limits. The initial setup before issues is in [bootstrap.md](bootstrap.md).

- [300-receipt-photos.md](300-receipt-photos.md): receipt photos on entries (S3 behind a storage interface, backup includes them)
- [391-payslips.md](391-payslips.md): monthly payslips, the net pay posted as a salary entry
- [392-year-end-settlement.md](392-year-end-settlement.md): year-end tax settlement result posted as a refund or extra tax
- [394-government-support-research.md](394-government-support-research.md): research note on public government-support sources (Gov24, Bokjiro) and a recommendation
- [56-card-coupang-kakaopay-import-research.md](56-card-coupang-kakaopay-import-research.md): research note on importing Woori Card, Woori Bank, Coupang and Kakao Pay history
- [393-payslip-year-end-import-research.md](393-payslip-year-end-import-research.md): research note comparing payslip and year-end import options
- [431-mark-support-deposit.md](431-mark-support-deposit.md): mark an income deposit as government support, by program, with undo
- [432-support-reminders.md](432-support-reminders.md): hand-entered expected government support payments with paid, due and missed states
- [433-gov24-program-lookup.md](433-gov24-program-lookup.md): Gov24 support program lookup behind a fakeable source (key is a user step)
- [449-decimal-patterns.md](449-decimal-patterns.md): the decimal digit limits live in shared/contract.ts instead of 14 copies
- [502-kit-line-chart.md](502-kit-line-chart.md): the monthly trend draws with the design-system LineChart instead of recharts
- [504-kit-data-table.md](504-kit-data-table.md): the net worth history table uses the design-system DataTable (sort, paging)
- [383-remove-mock-trading-screens.md](383-remove-mock-trading-screens.md): Mock trading page, menu item, dashboard card and KakaoTalk settings removed from the frontend
- [384-remove-mock-backend.md](384-remove-mock-backend.md): mock trading, picks, news and KakaoTalk backend removed; budget overruns show as a banner
