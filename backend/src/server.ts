import { Pool } from 'pg';
import { PgBoss } from 'pg-boss';

import { createApp, serviceDate } from './app.js';
import { baseRateSourceFromEnv, benchmarkQueue } from './benchmark-fetch.js';
import { dailySavesQueue } from './daily-saves.js';
import { kakaoConfigFromEnv } from './kakao/api.js';
import { comparisonFor } from './kakao/comparison.js';
import { kakaoDailySummaryQueue } from './kakao/daily-summary.js';
import { notifyDayTradeSales } from './kakao/day-trade-events.js';
import { notifyLongHoldQuestions } from './kakao/long-hold-events.js';
import { createNotifier } from './kakao/notifier.js';
import { notifyPickBought } from './kakao/pick-events.js';
import { createKakaoService } from './kakao/service.js';
import { skillConfigFromEnv } from './kakao/skill.js';
import { budgetAlertQueue } from './ledger/budget-alert.js';
import { supportProgramsFromEnv } from './ledger/support-programs.js';
import { dayTradeQueue } from './mock/day-trade.js';
import { longHoldQueue } from './mock/long-hold.js';
import { snapshotOpenAccount } from './mock/snapshots.js';
import { logNewsEvent, newsQueue, newsSourceFromEnv } from './news/index.js';
import { listPeople } from './people.js';
import { forEachPerson, ownerOnlyMessenger } from './per-person.js';
import {
  claudeFromEnv,
  logPickEvent,
  pickBuyDeps,
  type PickDeps,
  pickQueue,
} from './picks/index.js';
import {
  liveSourceFromEnv,
  logPriceEvent,
  PRICE_QUEUE,
  priceQueue,
  sourcesFromEnv,
} from './prices/index.js';
import { HOLIDAY_QUEUE, holidayQueue } from './prices/krx-calendar.js';
import { heldUsSecurityIds } from './prices/store.js';
import { backgroundJobs, shutdownOnce } from './runtime.js';
import { listenHost, sharedAuth } from './standard/auth.js';
import { createPool } from './standard/db.js';
import { schedulePurge } from './standard/idempotency.js';
import { jobBossOptions, type JobQueue, jobsModeFromEnv, startJobs } from './standard/jobs.js';
import { storageFromEnv } from './storage-s3.js';
import { accessFromEnv, LOCAL_USER_ID, runAsUser, scopedPool } from './user-scope.js';

const port = Number(process.env['PORT'] ?? 3105);
const databaseUrl = process.env['DATABASE_URL'];
if (!databaseUrl) throw new Error('DATABASE_URL is required');
// createPool adds the 'error' listeners, so a lost idle connection is logged and does not end the process (#178).
const pool = createPool(new Pool({ connectionString: databaseUrl }));
// #1471 Stored Idempotency-Key answers expire after a day; this deletes them every few hours.
schedulePurge(pool);
// Without the sign-in (local development) the API listens on 127.0.0.1 only; with it, on every interface (#866, #898).
const auth = sharedAuth();
// #444 Row-level security shows each request only its user's rows. The Kakao skill has no signed-in user, so it acts
// for the owner (OWNER_USER_ID, the owner's shared-auth id). #539 The jobs run once per person (`forEachPerson`) on
// `jobPool`, which takes the person from the run; the shared jobs (prices, news, base rate, holidays) use the plain
// pool because their tables hold no person's data. The expired-key purge above works on idempotency_keys.
const ownerUserId = process.env['OWNER_USER_ID'] || (auth ? undefined : LOCAL_USER_ID);
if (!ownerUserId) {
  throw new Error(
    "OWNER_USER_ID is required when the shared sign-in is on (the owner's shared-auth user id)",
  );
}
const ownerPool = scopedPool(pool, ownerUserId);
const jobPool = scopedPool(pool);
// Until the database role is subject to row-level security, only the owner may use the API (a local run has no sign-in).
const access = auth ? await accessFromEnv(pool) : undefined;
// While the role skips row-level security a job for each person would see everyone's rows, so only the owner's runs.
const people = () => listPeople(pool, { ownerUserId, isolated: access?.isolated ?? false });
const perPerson = (queue: JobQueue): JobQueue => forEachPerson(queue, people);
const prices = sourcesFromEnv();
const news = newsSourceFromEnv();
// #433 The Gov24 program lookup needs DATA_GO_KR_SERVICE_KEY; without it the lookup answers 503.
const supportPrograms = supportProgramsFromEnv();
const kis = liveSourceFromEnv();
const claude = claudeFromEnv();
// PRICE_JOBS=off still works (the old switch); JOBS_MODE=off|send is the shared one (docs: price-source.md).
const mode = process.env['PRICE_JOBS'] === 'off' ? 'off' : jobsModeFromEnv();
const jobs = backgroundJobs(mode);
// #311 Without the Kakao settings the card says it is not set up; the web app is KAKAO_APP_URL, or the redirect URI's origin when both share one.
const kakaoConfig = kakaoConfigFromEnv();
const kakao = {
  service: createKakaoService(ownerPool, { config: kakaoConfig }),
  appUrl: kakaoConfig ? (kakaoConfig.appUrl ?? new URL(kakaoConfig.redirectUri).origin) : undefined,
};
// #313 Every event (pick, sale, question, daily summary) goes out through this one notifier.
const notifier = createNotifier(ownerOnlyMessenger(kakao.service, ownerUserId), {
  link: kakao.appUrl,
});
// #308 The daily pick: Claude plus the all-in buy of #307. Without an Anthropic key there is none. #313 The buy goes to KakaoTalk once it is saved.
const pick: PickDeps | undefined = claude
  ? {
      claude,
      ...pickBuyDeps(jobPool, kis, () => serviceDate()),
      onBought: (pickId) => notifyPickBought(jobPool, notifier, pickId, logPickEvent),
      log: logPickEvent,
    }
  : undefined;
// #300 Receipt photos go to the private bucket named by PHOTO_BUCKET; without it photos are off.
const server = createApp(pool, {
  photoStorage: storageFromEnv(),
  supportPrograms,
  prices,
  kis,
  priceLog: logPriceEvent,
  news,
  newsLog: logNewsEvent,
  pick,
  auth,
  jobsStatus: jobs.status,
  toolsPublicKey: process.env['AI_TOOLS_PUBLIC_KEY'],
  kakao,
  kakaoSkill: { config: skillConfigFromEnv() },
  access,
  skillUserId: ownerUserId,
  meSummaryToken: process.env['ME_SUMMARY_TOKEN'],
}).listen(port, listenHost(auth !== undefined), () => console.log(`API http://localhost:${port}`));
// #178: jobs start after the API listens; a start-up failure is logged and the API keeps serving.
// #235: a failed start is retried with a new PgBoss a few times (runtime.ts START_RETRY_DELAYS_MS).
void jobs.start(
  () => new PgBoss(jobBossOptions(databaseUrl)),
  (boss) =>
    startJobs(
      boss,
      // After each daily fetch the open mock account's value is saved for the return chart (#54).
      [
        // #539 The fetch is shared (prices and rates are public data) and asks each person which US securities they
        // hold; the account snapshot after it is each person's own.
        priceQueue(
          pool,
          prices,
          logPriceEvent,
          async (now) => {
            let failed = 0;
            for (const userId of await people()) {
              try {
                await runAsUser(userId, () => snapshotOpenAccount(jobPool, now));
              } catch {
                failed += 1;
              }
            }
            if (failed > 0) throw new Error(`The account snapshot failed for ${failed} person(s)`);
          },
          undefined,
          async () => {
            const held = new Set<number>();
            for (const userId of await people()) {
              for (const id of await runAsUser(userId, () => heldUsSecurityIds(jobPool)))
                held.add(id);
            }
            return [...held];
          },
        ),
        // #185 Fixed costs, finished reports and net worth once a day; the app's on-open calls stay as a fallback.
        perPerson(dailySavesQueue(jobPool)),
        // #309 Day trades are sold at +5% or -3% every minute during market hours.
        perPerson(
          dayTradeQueue(jobPool, kis, () => serviceDate(), {
            log: logPriceEvent,
            // #313 Each sale goes to KakaoTalk once it is saved.
            onSold: (sold) =>
              notifyDayTradeSales(jobPool, notifier, sold, serviceDate(), logPriceEvent),
          }),
        ),
        // #313 The account summary to KakaoTalk once a day after the close.
        perPerson(
          kakaoDailySummaryQueue(jobPool, notifier, kakao.service, undefined, {
            // #294 The deposit, Buffett and Renaissance returns over the account's own period.
            comparison: (accountId, day) => comparisonFor(jobPool, accountId, day),
            // lastPrice works after the close too (it is the day's close then); when KIS cannot answer, the stored close is used.
            livePrice: kis ? async (symbol) => (await kis.lastPrice(symbol)).price : undefined,
          }),
        ),
        // #299 Budget overrun alerts to KakaoTalk, at most one per budget per month.
        perPerson(budgetAlertQueue(jobPool, notifier, kakao.service)),
        // #306 Economy headlines at 07:30 on weekdays, for the daily pick.
        newsQueue(pool, news, logNewsEvent),
        // #308 Claude's pick and the all-in buy at 08:00 on weekdays, after the news fetch.
        perPerson(pickQueue(jobPool, pick)),
        // #294 The Bank of Korea base rate for the deposit comparison.
        benchmarkQueue(pool, baseRateSourceFromEnv(), logPriceEvent),
        // #310 The morning keep-or-sell question of each long hold.
        // #313 Each morning question also goes to KakaoTalk, with the live price when KIS answers.
        perPerson(
          longHoldQueue(jobPool, kis, undefined, (positionIds) => {
            // Not awaited: one live quote and one send per position can take many seconds each, and the next minute's
            // tick (the 09:00 sales) must not wait for them. The notify function never throws.
            void notifyLongHoldQuestions(
              jobPool,
              notifier,
              positionIds,
              kis ? async (symbol) => (await kis.lastPrice(symbol)).price : undefined,
              logPriceEvent,
            );
            return Promise.resolve();
          }),
        ),
        // #321 The KRX holiday calendar, read from KIS about monthly.
        holidayQueue(pool, kis, logPriceEvent),
      ],
      { mode },
    ),
  // A server that was off at 12:00 fetches once when it starts; the handler skips it when nothing is due.
  // No key: a `singleton` queue allows one running job per key, so a keyed job could overlap the cron's job.
  (started) => Promise.all([started.send(PRICE_QUEUE, {}), started.send(HOLIDAY_QUEUE, {})]),
);
const shutdown = shutdownOnce(server, jobs, pool);
process.on('SIGTERM', () => void shutdown());
process.on('SIGINT', () => void shutdown());
