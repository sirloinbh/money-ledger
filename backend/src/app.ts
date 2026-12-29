import { meHandler } from '@sirloinbh/auth-client';
import express from 'express';
import type { Pool } from 'pg';
import { types } from 'pg';

import { tools } from './ai-tools.js';
import { backupRouter } from './backup.js';
import { benchmarkRouter } from './benchmark.js';
import { goalsRouter } from './goals.js';
import { kakaoRouter } from './kakao/router.js';
import type { KakaoService } from './kakao/service.js';
import { skillHandlers, type SkillOptions } from './kakao/skill.js';
import { budgetsRouter } from './ledger/budgets.js';
import { cardDeductionRouter } from './ledger/card-deduction.js';
import { cardImportRouter } from './ledger/card-import.js';
import { readCardSheet } from './ledger/card-import-xls.js';
import { categoriesRouter } from './ledger/categories.js';
import { seedCategoriesOnFirstRequest } from './ledger/default-categories.js';
import { entriesRouter } from './ledger/entries.js';
import { entryCsvRouter } from './ledger/entry-csv.js';
import { fixedCostsRouter } from './ledger/fixed-costs.js';
import { loansRouter } from './ledger/loans.js';
import { payslipsRouter } from './ledger/payslips.js';
import { periodsRouter } from './ledger/periods.js';
import { deleteEntryPhotos, photosRouter } from './ledger/photos.js';
import { recurringRouter } from './ledger/recurring.js';
import { reportsRouter } from './ledger/reports.js';
import { rulesRouter } from './ledger/rules.js';
import { savingsRouter } from './ledger/savings.js';
import { settlementRouter } from './ledger/settlement.js';
import { summaryRouter } from './ledger/summary.js';
import { supportRouter } from './ledger/support.js';
import { type SupportProgramSource, supportProgramsRouter } from './ledger/support-programs.js';
import { supportRemindersRouter } from './ledger/support-reminders.js';
import { trendRouter } from './ledger/trend.js';
import { mockAccountsRouter } from './mock/accounts.js';
import { mockHoldingsRouter } from './mock/holdings.js';
import { addNextDayRoute, mockQuestionsRouter } from './mock/long-hold.js';
import { mockOrdersRouter } from './mock/orders.js';
import { mockAccountPositionsRouter, mockPositionsRouter } from './mock/positions.js';
import { mockQuotesRouter } from './mock/quotes.js';
import { mockSnapshotsRouter } from './mock/snapshots.js';
import { type NewsLog, newsRouter, type NewsSource } from './news/index.js';
import { recordPersonOnFirstRequest } from './people.js';
import { type PickDeps, picksRouter } from './picks/index.js';
import { assetsRouter } from './portfolio/assets.js';
import { incomeRouter } from './portfolio/income.js';
import { netWorthRouter } from './portfolio/net-worth.js';
import { type PriceLog, type PriceSources, pricesRouter } from './prices/index.js';
import type { KisSource } from './prices/kis.js';
import { searchRouter } from './search.js';
import { setInt8Parser } from './standard/db.js';
import { appCommit } from './standard/health.js';
import { errorHandler, notFound, requestLog, serviceDate } from './standard/http.js';
import { idempotent } from './standard/idempotency.js';
import { registerLevelRoutes } from './standard/level.js';
import { registerMeSummary } from './standard/me-summary.js';
import { apiRateLimit } from './standard/rate-limit.js';
import { registerToolRoutes } from './standard/tools.js';
import { settingsHandlers } from './standard/user-settings.js';
import type { ObjectStorage } from './storage.js';
import { type Access, ownerOnly, scopedPool, toolsAsCaller, userScope } from './user-scope.js';

// DATE columns stay YYYY-MM-DD strings so the service time zone never shifts them.
types.setTypeParser(1082, (value) => value);
setInt8Parser(types);

export { serviceDate };

type AppOptions = {
  // #300 Where receipt photos are kept. Without it the photo routes answer 503 and nothing is stored.
  photoStorage?: ObjectStorage | undefined;
  today?: (() => string) | undefined;
  now?: (() => Date) | undefined;
  requestsPerMinute?: number | undefined;
  // Price sources for immediate fetches (#51). None by default: tests and a server without keys fetch nothing.
  prices?: PriceSources | undefined;
  priceLog?: PriceLog | undefined;
  // #305 Live prices and the order book (KIS). None by default: /api/mock/quotes then answers 503.
  kis?: KisSource | undefined;
  // #187 Receives work that runs after an answer was sent (the fetch on linking an asset). By default it just
  // runs; tests collect and await it so none outlives its test.
  background?: ((task: Promise<void>) => void) | undefined;
  // #306 Economy news source. None by default: the manual fetch then answers 503.
  news?: NewsSource | undefined;
  // #308 The daily pick's Claude client and buy. None by default: the manual run then answers 503.
  pick?: PickDeps | undefined;
  newsLog?: NewsLog | undefined;
  // The shared sign-in session check (#149). None by default: tests and local development run open.
  auth?: express.RequestHandler | undefined;
  // Read-only background job status (ADR-0018). Mounted after `auth`, so it needs the shared sign-in.
  jobsStatus?: express.RequestHandler | undefined;
  // shared-ai's public key (project-standards#711). None by default: /internal/tools is then a JSON 404.
  toolsPublicKey?: string | undefined;
  // #311 The KakaoTalk connection and the URL of the web app (for the login return and message links). None: no /api/kakao.
  kakao?: { service: KakaoService; appUrl?: string | undefined };
  // #312 The public chatbot webhook at /kakao/skill (not under /api, so not behind the sign-in). With no config every
  // request is refused.
  kakaoSkill?: SkillOptions | undefined;
  /** Who may use the API while the database role skips row-level security (#444); none: everyone signed in. */
  access?: Access | undefined;
  /** The token shared-auth sends to read a user's summary (#1600); none: only the signed-in route exists. */
  meSummaryToken?: string | undefined;
  /** The user the public Kakao skill acts for (it has no sign-in): the owner's shared-auth id, or the local user. */
  skillUserId?: string | undefined;
  // #433 The government support program lookup (Gov24 on data.go.kr). None by default: the lookup answers 503.
  supportPrograms?: SupportProgramSource | undefined;
};

export function createApp(basePool: Pool, options: AppOptions = {}) {
  // Every request's queries run as the signed-in user (#444); jobs started outside the app use the plain pool.
  const pool = scopedPool(basePool);
  const today = options.today ?? (() => serviceDate());
  const now = options.now ?? (() => new Date());
  const app = express();
  app.disable('x-powered-by');
  // project-standards#658: a request ID and one JSON log line for every request, first so a 429 has them too.
  app.use(requestLog);
  // Same level as the /api/ limit in frontend/nginx.conf (10 r/s), for requests that skip nginx.
  // Per client IP. CodeQL js/missing-rate-limiting recognizes this middleware (#70).
  apiRateLimit(
    app,
    options.requestsPerMinute === undefined ? {} : { limitPerMinute: options.requestsPerMinute },
  );
  // Public on purpose and registered before the sign-in, so the health check never depends on it (#178).
  app.get('/api/health', async (_req, res) => {
    await pool.query('SELECT 1');
    res.json({ ok: true, service: 'money-ledger', today: today(), commit: appCommit() });
  });
  // #149: the shared sign-in guards every other /api route; it is mounted before any of them registers.
  // After the rate limit, so a flood of unsigned requests does not reach the auth service.
  if (options.auth) app.use('/api', options.auth);
  app.use('/api', userScope(options.auth !== undefined, options.access));
  // #444 A person who signs in for the first time gets the default categories (a local run has one user, the owner's).
  if (options.auth) app.use('/api', seedCategoriesOnFirstRequest(pool));
  // #539 The background jobs run for every person the app has seen, so a person is recorded on their first request.
  if (options.auth) app.use('/api', recordPersonOnFirstRequest(pool));
  app.get('/api/me', meHandler);
  // #1600: what the account center shows for "my apps": counts and last activity of the user's records, no content.
  registerMeSummary(app, {
    app: 'money-ledger',
    pool,
    tables: [
      ['ledger_entries', 'updated_at'],
      ['ledger_categories', 'updated_at'],
      ['ledger_budgets', 'updated_at'],
      ['ledger_fixed_costs', 'updated_at'],
      ['ledger_loans', 'updated_at'],
      ['ledger_savings', 'updated_at'],
      ['ledger_payslips', 'updated_at'],
      ['savings_goals', 'updated_at'],
      ['portfolio_assets', 'updated_at'],
      ['portfolio_trades', 'updated_at'],
      ['mock_accounts', 'created_at'],
      ['mock_orders', 'created_at'],
    ],
    serviceToken: options.meSummaryToken,
  });
  if (options.jobsStatus) app.get('/api/jobs/status', options.jobsStatus);
  // Mounted before the app-wide JSON parser: an import of up to 2,000 rows has its own, larger limit (#44).
  app.use('/api/ledger/entries/csv', entryCsvRouter(pool, { today }));
  // #57 A card usage file is sent as raw bytes (up to 5 MB), so it is parsed by its own router.
  app.use(
    '/api/ledger/entries/card-import',
    cardImportRouter(pool, { readSheet: readCardSheet, storage: options.photoStorage }),
  );
  // #300 A photo is sent as raw bytes, so its router reads the body itself; deleting an entry also removes its files.
  app.use('/api/ledger/entries/:id', deleteEntryPhotos(pool, options.photoStorage));
  app.use('/api/ledger/entries/:entryId/photos', photosRouter(pool, options.photoStorage));
  // #298 A restore carries the whole database, so it has its own, larger body limit. It is the owner's alone (#570):
  // it replaces the shared tables too.
  app.use('/api/backup/restore', ownerOnly(options.access));
  app.use('/api/backup', backupRouter(pool, { today, storage: options.photoStorage }));
  // #312 Public webhook: before the app-wide JSON parser, so nothing is parsed before the secret is checked.
  if (options.kakaoSkill)
    app.use(
      '/kakao/skill',
      ...skillHandlers(options.skillUserId ? scopedPool(basePool, options.skillUserId) : pool, {
        ...options.kakaoSkill,
        today,
        kis: options.kakaoSkill.kis ?? options.kis,
        now: options.kakaoSkill.now ?? now,
      }),
    );
  app.use(express.json({ limit: '256kb' }));
  // #1327, #543: per-user time zone and currency; `saved: false` tells the first-run guide to show.
  const settings = settingsHandlers(pool);
  app.get('/api/settings', settings.get);
  app.put('/api/settings', settings.put);
  app.use('/api/ledger/budgets', budgetsRouter(pool));
  app.use('/api/ledger/categories', categoriesRouter(pool));
  // The create routes take an Idempotency-Key (#446): a repeated key answers with the first result.
  const once = idempotent(pool);
  app.use('/api/ledger/entries', once, entriesRouter(pool));
  app.use('/api/ledger/fixed-costs', fixedCostsRouter(pool, { today }));
  app.use('/api/ledger/loans', once, loansRouter(pool, { today, storage: options.photoStorage }));
  app.use('/api/ledger/savings', once, savingsRouter(pool, { today }));
  app.use('/api/goals', goalsRouter(pool, { today }));
  app.use('/api/ledger/recurring', recurringRouter(pool, today));
  app.use('/api/ledger/tax', cardDeductionRouter(pool, { today }));
  app.use(
    '/api/ledger/payslips',
    once,
    payslipsRouter(pool, { today, storage: options.photoStorage }),
  );
  app.use(
    '/api/ledger/settlements',
    settlementRouter(pool, { today, storage: options.photoStorage }),
  );
  app.use('/api/ledger/support/programs', supportProgramsRouter(options.supportPrograms));
  app.use('/api/ledger/support/reminders', supportRemindersRouter(pool, { today }));
  app.use('/api/ledger/support', supportRouter(pool, { today }));
  app.use('/api/ledger/rules', rulesRouter(pool));
  app.use('/api/ledger/summary', summaryRouter(pool));
  app.use('/api/reports', reportsRouter(pool, { today }));
  app.use('/api/ledger/trend', trendRouter(pool));
  app.use('/api/ledger/periods', periodsRouter(pool));
  app.use(
    '/api/portfolio/assets',
    once,
    assetsRouter(pool, {
      today,
      now,
      prices: options.prices ?? {},
      log: options.priceLog ?? (() => undefined),
      background: options.background ?? (() => undefined),
    }),
  );
  app.use('/api/portfolio/net-worth', netWorthRouter(pool, { today }));
  app.use('/api/portfolio/income', incomeRouter(pool, today));
  app.use('/api/search', searchRouter(pool));
  // #570 One KakaoTalk connection, the owner's.
  app.use('/api/kakao', ownerOnly(options.access));
  if (options.kakao)
    app.use('/api/kakao', kakaoRouter(options.kakao.service, { appUrl: options.kakao.appUrl }));
  app.use('/api/mock/accounts/:accountId/orders', mockOrdersRouter(pool, today));
  app.use('/api/mock/accounts/:accountId/holdings', mockHoldingsRouter(pool, today));
  app.use('/api/mock/accounts/:accountId/snapshots', mockSnapshotsRouter(pool));
  app.use('/api/mock/accounts/:accountId/return', benchmarkRouter(pool, today));
  app.use('/api/mock/accounts', mockAccountsRouter(pool));
  app.use('/api/mock/quotes', mockQuotesRouter(pool, options.kis));
  app.use(
    '/api/mock/accounts/:accountId/positions',
    mockAccountPositionsRouter(pool, today, options.kis),
  );
  app.use(
    '/api/mock/positions',
    mockPositionsRouter(pool, (router) => addNextDayRoute(router, pool, options.kis, now)),
  );
  app.use('/api/mock/accounts/:accountId/next-day-questions', mockQuestionsRouter(pool, now));
  app.use(
    '/api/prices',
    pricesRouter(pool, {
      sources: options.prices ?? {},
      today,
      now,
      log: options.priceLog ?? (() => undefined),
    }),
  );
  app.use(
    '/api/news',
    newsRouter(pool, {
      source: options.news,
      today,
      now,
      log: options.newsLog ?? (() => undefined),
    }),
  );
  app.use('/api/picks', picksRouter(pool, { deps: options.pick, today, now }));
  // #425: the Level menu (central module, project-standards#1268). Its tables have no user_id: the owner's alone (#570).
  app.use('/api/level', ownerOnly(options.access));
  registerLevelRoutes(app, pool);
  // AI tools for shared-ai on /internal/tools: outside /api, so nginx never forwards them and the signed call
  // token, not the session, is the check. shared-ai signs the tool and jti claims, so the app requires them.
  registerToolRoutes(app, {
    app: 'money-ledger',
    // With the sign-in on, a tool call runs as the user its signed token names (#444).
    tools: options.auth ? toolsAsCaller(tools, options.access) : tools,
    pool,
    publicKey: options.toolsPublicKey,
    requireBinding: true,
  });
  app.use('/api', notFound);
  app.use(errorHandler);
  return app;
}
