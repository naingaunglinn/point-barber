import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/common/database/prisma.service.js';
import { type FreshDatabase, freshDatabase } from './helpers/databases.js';
import { type TestApp, startTestApp } from './helpers/test-app.js';

// add-data-import task 1.7 - the queue `import.run` (ADR-002 · design D6): created by the one migrate step
// (db/scripts/migrate.mjs → QUEUES) with 3 retries, backoff, completed jobs kept 30 days and an expiry of
// one hour, because a confirm of 10,000 rows outlasts the pg-boss default of 15 minutes.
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

describe('add-data-import · the queue import.run (ADR-002 · design D6)', () => {
  it('is created by the migrate step with 3 retries, backoff, 30 days kept and a 1 hour expiry', async () => {
    const queues = await prisma.$queryRaw<
      {
        retry_limit: number;
        retry_backoff: boolean;
        deletion_seconds: number;
        expire_seconds: number;
      }[]
    >`
      SELECT retry_limit, retry_backoff, deletion_seconds, expire_seconds
      FROM pgboss.queue WHERE name = 'import.run'`;
    expect(queues).toStrictEqual([
      { retry_limit: 3, retry_backoff: true, deletion_seconds: 30 * 86_400, expire_seconds: 3_600 },
    ]);
  });
});
