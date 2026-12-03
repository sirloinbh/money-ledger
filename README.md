# Household ledger and assets

A personal service for recording income and spending and an asset portfolio, to see the flow of money. There is one user (me); in production the app sits behind the shared owner-only sign-in.

## What and why

I wanted my household money in one place: what came in, what went out, what I own, and whether I am on track for my goals. The ledger records daily entries and fixed costs, the portfolio values my assets at the latest closing prices, and reports roll both up by month and year. Mock trading used to be part of this app; it moved to its own app ([#1226](https://github.com/sirloinbh/project-standards/issues/1226)). It is a single-owner tool, so there is no sign-up and nothing is shown to anyone else.

## Screenshots

Screenshots arrive with the screenshot work in [project-standards#1304](https://github.com/sirloinbh/project-standards/issues/1304).

## Demo

The app runs at `money-ledger.<root domain>` behind the shared owner-only sign-in, so there is no public demo. To try it, follow [Run](#run).

## Features

- **Ledger**: income and spending entries with splits, receipt photos, categories with rules that classify new entries, CSV import and export, and card statement import.
- **Fixed costs and recurring**: fixed costs, recurring-entry suggestions, loans, savings, and prepaid balances.
- **Tax**: card deduction tracking, payslips, and a year-end view.
- **Asset portfolio**: assets with allocation and net-worth history, investment income, and valuation in KRW at the latest stored closing price and exchange rate (KRW and USD).
- **Goals and budgets**: savings goals with a target amount and date, and budget progress by category.
- **Reports and dashboard**: day log, monthly summary and trend, category share, and saved reports.
- **Support programs**: a list of public support programs with reminders.
- **KakaoTalk summaries**: a daily summary and alerts sent to me through KakaoTalk.
- **Backup** and read tools for shared-ai: entries and a daily summary can be asked about through the shared AI service.

## Architecture

```text
 price sources (KRX, Tiingo, Eximbank)
          |
          v
 pg-boss jobs ---> Express API ---> PostgreSQL
 (daily prices)         |
                        +--> React app (ledger, portfolio, goals, reports)
                        +--> shared-auth (owner-only sign-in)
                        +--> shared-ai (read tools)
```

- `backend/`: Express 5 API with Zod validation, and the job runner (pg-boss) that fetches prices once a day.
- `frontend/`: React 19, Vite, TanStack Query, Recharts and Tailwind, with the shared design system.
- `database/`: plain SQL migrations.
- Sign-in comes from [shared-auth](https://github.com/sirloinbh/shared-auth); the AWS infrastructure lives in [shared-aws-infrastructure](https://github.com/sirloinbh/shared-aws-infrastructure).

## Technical highlights

- **Money is never a float.** KRW amounts are whole-won `bigint`; quantities, unit prices and exchange rates are `numeric` and travel as decimal strings. Rounding happens once, in SQL, so a stored trade amount never changes when a rate moves later. The rules are in [AGENTS.project.md](AGENTS.project.md).
- **Closing prices only, from documented sources.** [docs/price-source.md](docs/price-source.md) records why each source was chosen (terms, limits, cost) before any adapter used it.
- **Classification you can audit.** Rules classify entries first and the reasoning is written down in [docs/ai-classification.md](docs/ai-classification.md).

## Run

```powershell
Copy-Item .env.example .env   # change the password, then run
docker compose up --build -d
```

Open http://localhost:8105 . Data is stored in the `money-ledger-data` volume; `docker compose down -v` deletes it. Node versions, the command table, ports and the repo layout are in [CONTRIBUTING.md](CONTRIBUTING.md).
