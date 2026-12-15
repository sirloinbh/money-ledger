import { readdir, readFile } from 'node:fs/promises';

import type { Pool } from 'pg';

import { createApp } from '../src/app.js';

type Call = (
  path: string,
  init?: { method?: string; body?: unknown; headers?: Record<string, string> },
) => Promise<{ status: number; data: Record<string, unknown>; headers: Headers }>;

// Ports fetch refuses to connect to ("bad port", WHATWG Fetch). On Windows the dynamic range can start at 1024,
// so listen(0) sometimes gets one of these; the helper then asks for another port (#51).
const fetchBlockedPorts = new Set([
  1, 7, 9, 11, 13, 15, 17, 19, 20, 21, 22, 23, 25, 37, 42, 43, 53, 69, 77, 79, 87, 95, 101, 102,
  103, 104, 109, 110, 111, 113, 115, 117, 119, 123, 135, 137, 139, 143, 161, 179, 389, 427, 465,
  512, 513, 514, 515, 526, 530, 531, 532, 540, 548, 554, 556, 563, 587, 601, 636, 989, 990, 993,
  995, 1719, 1720, 1723, 2049, 3659, 4045, 4190, 5060, 5061, 6000, 6566, 6665, 6666, 6667, 6668,
  6669, 6679, 6697, 10080,
]);

export async function listen(app: ReturnType<typeof createApp>) {
  for (;;) {
    const server = app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve, reject) => {
      server.once('listening', resolve);
      server.once('error', reject);
    });
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('No TCP address');
    if (!fetchBlockedPorts.has(address.port)) return { server, port: address.port };
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

export async function withApi(
  pool: Pool,
  run: (call: Call) => Promise<void>,
  options: Parameters<typeof createApp>[1] = {},
) {
  const { server, port } = await listen(createApp(pool, options));
  try {
    const address = { port };
    await run(async (path, init = {}) => {
      const headers =
        init.body === undefined
          ? init.headers
          : { 'content-type': 'application/json', ...init.headers };
      const response = await fetch(`http://127.0.0.1:${address.port}${path}`, {
        method: init.method ?? 'GET',
        ...(headers === undefined ? {} : { headers }),
        ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
      });
      // 204 No Content has no body.
      const text = await response.text();
      return {
        status: response.status,
        data: (text ? JSON.parse(text) : {}) as Record<string, unknown>,
        headers: response.headers,
      };
    });
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
}

/** Runs a migration file from database/migrations against the test DB (they are all safe to re-run). */
export async function runMigration(pool: Pool, file: string) {
  const sql = await readFile(new URL(`../../database/migrations/${file}`, import.meta.url), 'utf8');
  // 068 made a category name unique per user. The old files name the old key in ON CONFLICT, so a re-run names the new one.
  await pool.query(sql.replaceAll('ON CONFLICT (kind, name)', 'ON CONFLICT (user_id, kind, name)'));
}

const migrationsDir = new URL('../../database/migrations/', import.meta.url);
let allMigrations: Promise<string[]> | undefined;

/** The SQL of every migration file in name order, read once per test file. */
function migrationSql() {
  allMigrations ??= readdir(migrationsDir).then((names) =>
    Promise.all(
      names
        .filter((name) => name.endsWith('.sql'))
        .sort()
        .map((name) => readFile(new URL(name, migrationsDir), 'utf8')),
    ),
  );
  return allMigrations;
}

/**
 * #320 Puts the test DB back to an empty, fully migrated schema: drops the `public` schema with everything in it
 * (CASCADE) and applies every migration file. Use it in a test's reset instead of a hand-written `DROP TABLE` list, so
 * a new table with a foreign key never breaks another file's reset. A test that needs a partly migrated schema (a
 * migration's own upgrade path) runs `runMigration` on top of its own `DROP TABLE` of just those tables instead.
 */
export async function resetDatabase(pool: Pool) {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public');
  for (const sql of await migrationSql()) await pool.query(sql);
}
