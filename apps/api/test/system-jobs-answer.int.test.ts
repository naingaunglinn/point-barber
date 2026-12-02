import { JOB_NAMES, systemJobsSchema } from '@point/shared';
import type { PgBoss } from 'pg-boss';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { jobRow, ownerBoss } from './builders/jobs.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-jobs-panel tasks 2.2 and 2.4 — "One item per job …", "Each item shows the schedule …" and "The answer
// carries no job data and the request changes nothing" (P1.SYS.05 · API-DATA-03 · CG-SEC-06). Monday
// 05/Oct/2026 11:00 AM MMT; the queues are the six of `main` plus the two of this change, and a stray
// `test.scratch`.
const mmt = (local: string) => new Date(`${local}+06:30`);
const PATH = '/api/v1/system/jobs';

let s: SeededApp;
let boss: PgBoss;
let cookie: string;
beforeAll(async () => {
  s = await seededApp(mmt('2026-10-05T11:00:00'));
  boss = await ownerBoss(s.db.ownerUrl);
  for (const name of ['exports.purge', 'integrity.check_weekly', 'test.scratch']) {
    await boss.createQueue(name);
  }
  cookie = (await s.signIn('E001')).cookie;
});
afterAll(async () => {
  await boss.stop({ graceful: false });
  await s.close();
});

interface Item {
  name: string;
  schedule?: string;
  last_success_at?: string;
  last_failure_at?: string;
  failures_24h: number;
  queued: number;
}
const read = async () => {
  const res = await s.http.get(PATH).set('Cookie', cookie);
  expect(res.status).toBe(200);
  return res;
};
const item = (items: Item[], name: string) => items.find((candidate) => candidate.name === name);

describe('add-jobs-panel · system · the answer of GET /v1/system/jobs', () => {
  it('Scenario: eighteen items in table order, zeros and no time for a queue that does not exist', async () => {
    await jobRow(boss, 'test.scratch', 'failed', { completedOn: mmt('2026-10-05T10:00:00') });
    const { items, backups } = (await read()).body as { items: Item[]; backups: unknown[] };
    expect(items.map((entry) => entry.name)).toStrictEqual([...JOB_NAMES]);
    expect(items.some((entry) => entry.name === 'test.scratch')).toBe(false);
    for (const name of ['notifications.purge', 'uploads.purge', 'import.run']) {
      expect(item(items, name)).toStrictEqual({
        name,
        ...(name === 'import.run'
          ? {}
          : { schedule: name === 'notifications.purge' ? '0 2 * * *' : '0 * * * *' }),
        failures_24h: 0,
        queued: 0,
      });
    }
    expect(backups).toHaveLength(3);
  });

  it('Scenario: the schedules, with members omitted rather than null', async () => {
    const { items } = (await read()).body as { items: Item[] };
    expect(item(items, 'notifications.purge')?.schedule).toBe('0 2 * * *');
    expect(item(items, 'attendance.detect_exceptions')?.schedule).toBe(
      '*/15 * * * * | 55 23 * * *',
    );
    for (const name of ['receipt.render', 'sync.code_tables', 'booking.noshow_alarm']) {
      expect(item(items, name)).not.toHaveProperty('schedule');
    }
  });

  it('Scenario: the times carry the +06:30 offset', async () => {
    await jobRow(boss, 'auth.cleanup', 'completed', { completedOn: mmt('2026-10-05T10:00:02') });
    await jobRow(boss, 'receipt.render', 'failed', { completedOn: mmt('2026-10-05T09:15:00') });
    await jobRow(boss, 'receipt.render', 'completed', { completedOn: mmt('2026-10-05T10:37:00') });
    const { items } = (await read()).body as { items: Item[] };
    expect(item(items, 'auth.cleanup')).toStrictEqual({
      name: 'auth.cleanup',
      schedule: '0 * * * *',
      last_success_at: '2026-10-05T10:00:02+06:30',
      failures_24h: 0,
      queued: 0,
    });
    expect(item(items, 'receipt.render')).toMatchObject({
      last_success_at: '2026-10-05T10:37:00+06:30',
      last_failure_at: '2026-10-05T09:15:00+06:30',
      failures_24h: 1,
    });
  });

  it('Scenario: a job with personal data in its payload leaks neither the address nor the error', async () => {
    await jobRow(boss, 'email.send', 'failed', {
      completedOn: mmt('2026-10-05T10:30:00'),
      data: { to: 'aung@point.test' },
      output: { message: 'connection refused' },
    });
    const res = await read();
    expect(res.text).not.toContain('aung@point.test');
    expect(res.text).not.toContain('connection refused');
    expect(item((res.body as { items: Item[] }).items, 'email.send')).toStrictEqual({
      name: 'email.send',
      last_failure_at: '2026-10-05T10:30:00+06:30',
      failures_24h: 1,
      queued: 0,
    });
    expect(systemJobsSchema.safeParse(res.body).success).toBe(true);
  });

  it('Scenario: A read leaves no trace', async () => {
    const counts = async () => {
      const audit = await s.prisma.audit_events.count();
      const { rows } = await boss.getDb().executeSql('SELECT count(*) AS n FROM pgboss.job');
      return [audit, Number((rows[0] as { n: string }).n)];
    };
    const before = await counts();
    await read();
    await read();
    expect(await counts()).toStrictEqual(before);
  });
});
