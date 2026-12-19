// Runs a job once per person (#539). The queue's own handler is unchanged: it uses the scoped pool, which reads the
// person from `runAsUser`, so every query in that run sees only that person's rows.
import type { Messenger } from './kakao/service.js';
import { type JobLog, type JobQueue, logJob } from './standard/jobs.js';
import { currentUserId, runAsUser } from './user-scope.js';

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * Wraps a queue so its handler runs for each person in turn. One person's failure is logged and never stops the
 * others; after the last person the job throws when anyone failed, so pg-boss retries it (every handler is safe to
 * run twice). The log line names the queue and the failure count, not the person's id.
 */
export function forEachPerson<T extends object>(
  queue: JobQueue<T>,
  people: () => Promise<string[]>,
  log: JobLog = logJob,
): JobQueue<T> {
  return {
    ...queue,
    handler: async (input, job) => {
      let failed = 0;
      for (const userId of await people()) {
        try {
          await runAsUser(userId, () => queue.handler(input, job));
        } catch (error) {
          failed += 1;
          log({
            level: 'error',
            event: 'person_job_failed',
            queue: queue.name,
            message: messageOf(error),
          });
        }
      }
      if (failed > 0) throw new Error(`${queue.name} failed for ${failed} person(s)`);
      return undefined;
    },
  };
}

/**
 * The KakaoTalk connection is the owner's alone (#539, user choice C), so a notice from another person's job must
 * not go out through it: it would reach the owner's phone. Only a run for the owner (or a run with no person) sends.
 */
export function ownerOnlyMessenger(messenger: Messenger, ownerUserId: string): Messenger {
  return {
    send: async (template) => {
      const person = currentUserId();
      if (person !== undefined && person !== ownerUserId) return;
      await messenger.send(template);
    },
  };
}
