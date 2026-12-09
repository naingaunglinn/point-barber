import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/common/database/prisma.service.js';
import { type FreshDatabase, freshDatabase } from './helpers/databases.js';
import { type TestApp, startTestApp } from './helpers/test-app.js';

// add-jobs-panel tasks 3.4 and 4.7 — "The exports.purge queue is hourly, retried three times and kept 30
// days" and "integrity.check_weekly runs every Monday at 05:00": the two queues exist after the one migrate
// step with the queue options, and the API (workers on) schedules them in Asia/Yangon.
let db: FreshDatabase;
let t: TestApp;
let prisma: PrismaService;

beforeAll(async () => {
  db = await freshDatabase();
  t = await startTestApp({ databaseUrl: db.url, jobs: true });
  prisma = t.app.get(PrismaService);
});
afterAll(async () => {
  await t.close();
  await db.drop();
});

describe('add-jobs-panel · the queues of exports.purge and integrity.check_weekly', () => {
  it('exports.purge: 3 retries with backoff, 30 days kept, hourly in Asia/Yangon', async () => {
    const queues = await prisma.$queryRaw<
      { retry_limit: number; retry_backoff: boolean; deletion_seconds: number }[]
    >`SELECT retry_limit, retry_backoff, deletion_seconds FROM pgboss.queue WHERE name = 'exports.purge'`;
    expect(queues).toStrictEqual([
      { retry_limit: 3, retry_backoff: true, deletion_seconds: 30 * 86_400 },
    ]);
    const schedules = await prisma.$queryRaw<{ cron: string; timezone: string }[]>`
      SELECT cron, timezone FROM pgboss.schedule WHERE name = 'exports.purge'`;
    expect(schedules).toStrictEqual([{ cron: '0 * * * *', timezone: 'Asia/Yangon' }]);
  });

  it('integrity.check_weekly: 3 retries, a one-hour expiry, Mondays at 05:00 in Asia/Yangon', async () => {
    const queues = await prisma.$queryRaw<{ retry_limit: number; expire_seconds: number }[]>`
      SELECT retry_limit, expire_seconds FROM pgboss.queue WHERE name = 'integrity.check_weekly'`;
    expect(queues).toStrictEqual([{ retry_limit: 3, expire_seconds: 3_600 }]);
    const schedules = await prisma.$queryRaw<{ cron: string; timezone: string }[]>`
      SELECT cron, timezone FROM pgboss.schedule WHERE name = 'integrity.check_weekly'`;
    expect(schedules).toStrictEqual([{ cron: '0 5 * * 1', timezone: 'Asia/Yangon' }]);
  });

  // add-notifications-inbox task 6.10 — "Rows older than 90 days are purged every night at 02:00" (ADR-002).
  it('notifications.purge: 3 retries with backoff, nightly at 02:00 in Asia/Yangon', async () => {
    const queues = await prisma.$queryRaw<{ retry_limit: number; retry_backoff: boolean }[]>`
      SELECT retry_limit, retry_backoff FROM pgboss.queue WHERE name = 'notifications.purge'`;
    expect(queues).toStrictEqual([{ retry_limit: 3, retry_backoff: true }]);
    const schedules = await prisma.$queryRaw<{ cron: string; timezone: string }[]>`
      SELECT cron, timezone FROM pgboss.schedule WHERE name = 'notifications.purge'`;
    expect(schedules).toStrictEqual([{ cron: '0 2 * * *', timezone: 'Asia/Yangon' }]);
  });
});

describe('add-attachments-upload · the queue of uploads.purge (design D11 · P8-RULE-18 · ADR-002)', () => {
  it('uploads.purge: 3 retries with backoff, 30 days kept, hourly in Asia/Yangon', async () => {
    const queues = await prisma.$queryRaw<
      { retry_limit: number; retry_backoff: boolean; deletion_seconds: number }[]
    >`SELECT retry_limit, retry_backoff, deletion_seconds FROM pgboss.queue WHERE name = 'uploads.purge'`;
    expect(queues).toStrictEqual([
      { retry_limit: 3, retry_backoff: true, deletion_seconds: 30 * 86_400 },
    ]);
    const schedules = await prisma.$queryRaw<{ cron: string; timezone: string }[]>`
      SELECT cron, timezone FROM pgboss.schedule WHERE name = 'uploads.purge'`;
    expect(schedules).toStrictEqual([{ cron: '0 * * * *', timezone: 'Asia/Yangon' }]);
  });
});
