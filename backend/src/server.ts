import { Pool } from 'pg';
import { PgBoss } from 'pg-boss';

import { createApp } from './app.js';
import { dailySavesQueue } from './daily-saves.js';
import { supportProgramsFromEnv } from './ledger/support-programs.js';
import { listPeople } from './people.js';
import { forEachPerson } from './per-person.js';
import { logPriceEvent, PRICE_QUEUE, priceQueue, sourcesFromEnv } from './prices/index.js';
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
// #444 Row-level security shows each request only its user's rows. OWNER_USER_ID is the owner's shared-auth id.
// #539 The jobs run once per person (`forEachPerson`) on `jobPool`, which takes the person from the run; the shared
// price job uses the plain pool because its tables hold no person's data. The expired-key purge above works on
// idempotency_keys.
const ownerUserId = process.env['OWNER_USER_ID'] || (auth ? undefined : LOCAL_USER_ID);
if (!ownerUserId) {
  throw new Error(
    "OWNER_USER_ID is required when the shared sign-in is on (the owner's shared-auth user id)",
  );
}
const jobPool = scopedPool(pool);
// Until the database role is subject to row-level security, only the owner may use the API (a local run has no sign-in).
const access = auth ? await accessFromEnv(pool) : undefined;
// While the role skips row-level security a job for each person would see everyone's rows, so only the owner's runs.
const people = () => listPeople(pool, { ownerUserId, isolated: access?.isolated ?? false });
const perPerson = (queue: JobQueue): JobQueue => forEachPerson(queue, people);
const prices = sourcesFromEnv();
// #433 The Gov24 program lookup needs DATA_GO_KR_SERVICE_KEY; without it the lookup answers 503.
const supportPrograms = supportProgramsFromEnv();
// PRICE_JOBS=off still works (the old switch); JOBS_MODE=off|send is the shared one (docs: price-source.md).
const mode = process.env['PRICE_JOBS'] === 'off' ? 'off' : jobsModeFromEnv();
const jobs = backgroundJobs(mode);
// #300 Receipt photos go to the private bucket named by PHOTO_BUCKET; without it photos are off.
const server = createApp(pool, {
  photoStorage: storageFromEnv(),
  supportPrograms,
  prices,
  priceLog: logPriceEvent,
  auth,
  jobsStatus: jobs.status,
  toolsPublicKey: process.env['AI_TOOLS_PUBLIC_KEY'],
  access,
  meSummaryToken: process.env['ME_SUMMARY_TOKEN'],
}).listen(port, listenHost(auth !== undefined), () => console.log(`API http://localhost:${port}`));
// #178: jobs start after the API listens; a start-up failure is logged and the API keeps serving.
// #235: a failed start is retried with a new PgBoss a few times (runtime.ts START_RETRY_DELAYS_MS).
void jobs.start(
  () => new PgBoss(jobBossOptions(databaseUrl)),
  (boss) =>
    startJobs(
      boss,
      [
        // #539 The fetch is shared (prices and rates are public data) and asks each person which US securities they hold.
        priceQueue(pool, prices, logPriceEvent, undefined, async () => {
          const held = new Set<number>();
          for (const userId of await people()) {
            for (const id of await runAsUser(userId, () => heldUsSecurityIds(jobPool)))
              held.add(id);
          }
          return [...held];
        }),
        // #185 Fixed costs, finished reports and net worth once a day; the app's on-open calls stay as a fallback.
        perPerson(dailySavesQueue(jobPool)),
      ],
      { mode },
    ),
  // A server that was off at 12:00 fetches once when it starts; the handler skips it when nothing is due.
  // No key: a `singleton` queue allows one running job per key, so a keyed job could overlap the cron's job.
  (started) => started.send(PRICE_QUEUE, {}),
);
const shutdown = shutdownOnce(server, jobs, pool);
process.on('SIGTERM', () => void shutdown());
process.on('SIGINT', () => void shutdown());
