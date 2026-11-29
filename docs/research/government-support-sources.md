# Government support sources and how to record them (#394)

Research date: **2026-11-29**. Public pages only; no login, no personal data. Card: [#394](https://github.com/sirloinbh/money-ledger/issues/394). The user still chooses the support types to track and creates any API key.

## Confidence

- **Read from the provider page:** items marked _official page_.
- **Not verified:** daily traffic limits and approval type (development/operation stage) were not in the page text that was read; check them on the page after logging in to apply for a key.
- **Secondary:** news and app-store descriptions. They are marked _secondary_.

## Sources

| Source                                                                                                                                                         | What it gives                                                                                                                                                                                                                                                                                                          | Access                                                          | Terms and limits                                                                                                                                    | Evidence      |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| data.go.kr, Ministry of the Interior and Safety, [공공서비스(혜택) 정보](https://www.data.go.kr/data/15113968/openapi.do) (the data behind Gov24 and 보조금24) | Public services of ministries, local governments and public bodies. Operations `serviceList`, `serviceDetail` and `supportConditions` under `/gov24/v3/`. Fields include name, target, selection criteria, support content, how to apply, deadline, agency, and coded conditions (for example income band, disability) | REST, JSON or XML, key (`serviceKey`) from a data.go.kr account | Free; license "no restriction"; updated in real time; registered 2023-05-24, modified 2025-12-29                                                    | official page |
| data.go.kr, Korea Social Security Information Service, [중앙부처복지서비스](https://www.data.go.kr/data/15090532/openapi.do) (the data behind Bokjiro)         | Central-government welfare services: list search (`callTp=L`, by keyword, life stage, target group, theme, age) and detail (`callTp=D`, by service ID)                                                                                                                                                                 | REST, **XML only**, key; list up to 500 rows per page           | Free; license "no restriction"; modified 2026-01-26. The page names the detail fields only as a wrapper, so the field list needs the attached guide | official page |
| Local-government welfare API (same agency)                                                                                                                     | Not read here. The Bokjiro local-government dataset is listed separately on data.go.kr                                                                                                                                                                                                                                 | key                                                             | Not checked                                                                                                                                         | not verified  |
| Payment notices by text or messenger                                                                                                                           | Not an API. The Ministry of the Interior and Safety says government bodies do not send links to payment recipients, and fake Gov24 messages exist ([YTN, 2026-04](https://www.ytn.co.kr/_ln/0103_202604111850031947), secondary)                                                                                       | None                                                            | Never parse or follow links in such messages                                                                                                        | secondary     |
| Gov24 "혜택알리미" (personal benefit alerts)                                                                                                                   | Alerts for about 6,000 public services through Gov24 and some bank apps ([korea.kr](https://www.korea.kr/news/policyNewsView.do?newsId=148965773), secondary)                                                                                                                                                          | The user signs in to Gov24 themself                             | Not an app integration                                                                                                                              | secondary     |

Portal terms that matter ([policy page](https://www.data.go.kr/ugs/selectPortalPolicyView.do), official page): do not give your account or password to others (articles 7 and 12), heavy API use may be restricted (article 14), and automated access for personal-data transfer must follow a method agreed with the ministry. A service key is tied to the account, so keep it in the server `.env`, never in the repo.

## What it can and cannot do

- **Can:** list public programs and their conditions, so the app could show "programs matching these conditions" with a link to the official page.
- **Cannot:** tell whether _this user_ qualifies or was _paid_. The public APIs describe programs, not people. Eligibility and payment status live behind Gov24, Bokjiro and bank accounts (login and consent), which are out of scope.
- **Payments** therefore stay plain deposits that the user (or a deposit rule) labels.

## Recommendation

**A. Keep payments manual-assisted; add a category and a reminder (recommended).**

1. A default income category "Government support" and a yearly total in the reports.
2. A "mark this deposit as support" action, and a recurring expected-payment reminder the user enters by hand (name, month, amount).
3. No API at first. Add the Gov24 service-list lookup later only if the user wants "programs I might qualify for", because it needs a key and gives program text, not eligibility.

**B. Add the program lookup now.** Needs the user's data.go.kr key and a decision on which conditions to filter. Useful for discovery, but it does not record money.

**C. Do nothing; keep using plain income entries.**

Follow-up cards if A is chosen (not registered yet): default category and yearly total; "mark deposit as support" action; expected-payment reminder. User steps: choose the support types to track; create a data.go.kr key only if B is chosen.
