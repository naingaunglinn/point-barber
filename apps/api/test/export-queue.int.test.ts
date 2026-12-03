import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/common/database/prisma.service.js';
import { type FreshDatabase, freshDatabase } from './helpers/databases.js';
import { type TestApp, startTestApp } from './helpers/test-app.js';

// add-data-export task 1.5 — the queue `export.run` (ADR-002 · design D4 / D6): created by the one migrate
// step (db/scripts/migrate.mjs → QUEUES) with 3 retries and backoff, and completed jobs kept 48 hours
// (EXPORT_JOB_KEEP_HOURS), so a retry after the file was stored still finds its state. The handler comes
// with part B; the `JOB_CATALOGUE` entry is #47's.
let db: FreshDatabase;
let t: TestApp;
let prisma: PrismaService;

beforeAll(async () => {
  db = await freshDatabase();
  t = await startTestApp({ databaseUrl: db.url });
  prisma = t.app.get(PrismaService);
});
afterAll(async () => {
  await t.close();
  await db.drop();
});

describe('add-data-export · data-management · the queue export.run (ADR-002 · design D6)', () => {
  it('is created by the migrate step with 3 retries, backoff and 48 hours of completed jobs', async () => {
    const queues = await prisma.$queryRaw<
      { retry_limit: number; retry_backoff: boolean; deletion_seconds: number }[]
    >`
      SELECT retry_limit, retry_backoff, deletion_seconds
      FROM pgboss.queue WHERE name = 'export.run'`;
    expect(queues).toStrictEqual([
      { retry_limit: 3, retry_backoff: true, deletion_seconds: 48 * 3600 },
    ]);
  });
});
