import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { insertBackupRun } from './builders/backups.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';
import { statementsOf } from './helpers/statements.js';

// add-backup-restore tasks 2.3 / 2.4 — "The runs list is filtered, newest first and bounded" (P8.BAK.01 ·
// API-DATA-08 · API-LIM-03 · CG-PERF-02). 40 runs at 10:00 AM on 05/Oct/2026: 20 DAILY (one a day, 3:00:04 AM
// MMT, the last 05/Oct), 10 WEEKLY (one a week) and 10 RESTORE_TEST (one a day), a few FAILED.
const PATH = '/api/v1/backups';
const DAY = 86_400_000;
const first = new Date('2026-09-16T03:00:04+06:30').getTime();

interface Item {
  id: string;
  kind: number;
  status: number;
  started_at: string;
}
let s: SeededApp;
let cookie: string;
beforeAll(async () => {
  s = await seededApp(new Date('2026-10-05T10:00:00+06:30'));
  cookie = (await s.signIn('E001')).cookie;
  for (let day = 0; day < 20; day += 1) {
    const at = new Date(first + day * DAY);
    await insertBackupRun(s.prisma, {
      kind: 1,
      status: day % 7 === 3 ? 3 : 2,
      startedAt: at.toISOString(),
      finishedAt: new Date(at.getTime() + 130_000).toISOString(),
    });
  }
  for (let week = 0; week < 10; week += 1) {
    const at = new Date(first - (week + 1) * 7 * DAY + 5_000);
    await insertBackupRun(s.prisma, {
      kind: 2,
      status: 2,
      startedAt: at.toISOString(),
      finishedAt: new Date(at.getTime() + 200_000).toISOString(),
    });
  }
  for (let day = 0; day < 10; day += 1) {
    const at = new Date(first - (day + 1) * DAY + 3_600_000);
    await insertBackupRun(s.prisma, {
      kind: 3,
      status: 2,
      startedAt: at.toISOString(),
      finishedAt: new Date(at.getTime() + 60_000).toISOString(),
    });
  }
});
afterAll(() => s.close());

const list = (query = '') => s.http.get(`${PATH}${query}`).set('Cookie', cookie);

describe('add-backup-restore · GET /v1/backups', () => {
  it('Scenario: the default page, 25 and then 15 by cursor, newest first, ties by id', async () => {
    const one = await list();
    expect(one.status).toBe(200);
    const items = one.body.items as Item[];
    expect(items).toHaveLength(25);
    expect(one.body.total).toBeNull();
    expect(one.body.next_cursor).toEqual(expect.any(String));
    expect(Object.keys(one.body).sort()).toStrictEqual([
      'items',
      'next_cursor',
      'summary',
      'total',
    ]);
    const two = await list(`?cursor=${one.body.next_cursor}`);
    const more = two.body.items as Item[];
    expect(more).toHaveLength(15);
    expect(two.body.next_cursor).toBeNull();
    const all = [...items, ...more];
    expect(new Set(all.map((item) => item.id)).size).toBe(40);
    const times = all.map((item) => Date.parse(item.started_at));
    expect(times).toStrictEqual([...times].sort((a, b) => b - a));
  });

  it('Scenario: two runs at the same instant are ordered by id descending', async () => {
    const at = '2026-10-05T09:00:00+06:30';
    const a = await insertBackupRun(s.prisma, { kind: 3, status: 1, startedAt: at });
    const b = await insertBackupRun(s.prisma, { kind: 3, status: 1, startedAt: at });
    const res = await list('?kind=3&from=2026-10-05&to=2026-10-05');
    expect((res.body.items as Item[]).map((item) => item.id)).toStrictEqual(
      [a, b].sort().reverse(),
    );
  });

  it('Scenario: kind=1&status=3 returns the failed daily runs only', async () => {
    const res = await list('?kind=1&status=3');
    const items = res.body.items as Item[];
    expect(items.length).toBeGreaterThan(0);
    expect(items.every((item) => item.kind === 1 && item.status === 3)).toBe(true);
    const repeated = await list('?kind=1&kind=2');
    expect((repeated.body.items as Item[]).every((item) => item.kind <= 2)).toBe(true);
  });

  it('Scenario: from = to = 2026-10-05 includes the run started 2026-10-04T20:30:04Z', async () => {
    const res = await list('?kind=1&from=2026-10-05&to=2026-10-05');
    const items = res.body.items as Item[];
    expect(items.map((item) => item.started_at)).toStrictEqual(['2026-10-05T03:00:04+06:30']);
    const before = await list('?kind=1&to=2026-10-04&limit=1');
    expect((before.body.items as Item[])[0]?.started_at).toBe('2026-10-04T03:00:04+06:30');
  });

  it('Scenario: limit 100 is 200 and 101 is 400 validation too_big', async () => {
    expect((await list('?limit=100')).status).toBe(200);
    const res = await list('?limit=101');
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({
      code: 'validation',
      errors: [{ field: 'limit', code: 'too_big' }],
    });
  });

  it('Scenario: kind=5, status=4 and a broken cursor are 400 validation', async () => {
    for (const query of ['?kind=5', '?status=4', '?cursor=abc']) {
      const res = await list(query);
      expect([query, res.status, res.body.code]).toStrictEqual([query, 400, 'validation']);
    }
  });

  it('Scenario: a page reads backup_runs in two statements, the page and the summary', async () => {
    const sql = await statementsOf(() => s.http.get(PATH).set('Cookie', cookie));
    expect(sql.filter((statement) => statement.includes('backup_runs'))).toHaveLength(2);
  });
});
