import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/common/database/prisma.service.js';
import { type FreshDatabase, freshDatabase } from './helpers/databases.js';
import { type TestApp, startTestApp } from './helpers/test-app.js';

// add-booking-noshow task 1.2 — the queues `booking.noshow_alarm` and `booking.noshow_autocancel` (ADR-002 · design D2):
// created by the one migrate step (db/scripts/migrate.mjs → QUEUES) with 3 retries, backoff and 30 days of completed
// jobs. The step skips a queue that exists, so a second run creates none (the test app has run it once; each name is
// still one row). Their handlers come with part A2.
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

describe('add-booking-noshow · booking · the two timer queues (ADR-002 · design D2)', () => {
  it('are created by the migrate step with 3 retries, backoff and 30 days of completed jobs', async () => {
    const queues = await prisma.$queryRaw<
      { name: string; retry_limit: number; retry_backoff: boolean; deletion_seconds: number }[]
    >`
      SELECT name, retry_limit, retry_backoff, deletion_seconds
      FROM pgboss.queue
      WHERE name IN ('booking.noshow_alarm', 'booking.noshow_autocancel')
      ORDER BY name`;
    expect(queues).toStrictEqual([
      {
        name: 'booking.noshow_alarm',
        retry_limit: 3,
        retry_backoff: true,
        deletion_seconds: 30 * 86_400,
      },
      {
        name: 'booking.noshow_autocancel',
        retry_limit: 3,
        retry_backoff: true,
        deletion_seconds: 30 * 86_400,
      },
    ]);
  });

  it('holds no job yet — nothing sends to the queues before the handlers of part A2', async () => {
    const jobs = await prisma.$queryRaw<{ count: bigint }[]>`
      SELECT count(*) AS count FROM pgboss.job
      WHERE name IN ('booking.noshow_alarm', 'booking.noshow_autocancel')`;
    expect(jobs[0]?.count).toBe(0n);
  });
});
