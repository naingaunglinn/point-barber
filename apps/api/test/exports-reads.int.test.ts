import { ExportFormat, ExportKind, ExportSize } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import type { PgBoss } from 'pg-boss';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { TransactionRunner } from '../src/common/database/transaction-runner.js';
import { ExportsRepository } from '../src/modules/platform/repositories/exports.repository.js';
import { InMemoryStorageService } from '../src/modules/platform/storage/in-memory-storage.service.js';
import { StorageService } from '../src/modules/platform/storage/storage.service.js';
import { attachmentRow } from './builders/attachments.js';
import { type JobState, jobRow, ownerBoss } from './builders/jobs.js';
import { cookieOf, createPerson, openSession, testCompany } from './helpers/people.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';
import { FixedClock } from './helpers/test-app.js';

// add-data-export 3.4 / 3.5 - *My exports* on the real tables (join to `pgboss.job`, the clock in the SQL). Monday 05/Oct/2026; U Kyaw Zin (E001, Admin) and Ko Aung (E004).
const mmt = (local: string) => new Date(`${local}+06:30`);
const KZ = FIXTURE_IDS.users.E001;
const KA = FIXTURE_IDS.users.E004;
const id = (n: number) => `0199a3f2-7c1e-7b3a-9d4e-${String(n).padStart(12, '0')}`;
type Ids = [string, string, string, string, string, string, string];
const [DONE, EARLY, OLD, OTHER, WAITED, RUNNING, LOST] = [1, 2, 3, 4, 5, 6, 7].map(id) as Ids;
const done = { state: 'completed', output: { row_count: 5001, truncated: false } } as const;
const failed = { state: 'failed', output: { message: 'export_too_large' } } as const;
let s: SeededApp;
let boss: PgBoss;
let cookie: string;
const clock = new FixedClock(mmt('2026-10-05T11:30:00'));

async function seed(
  exportId: string,
  user: string,
  createdAt: string,
  job: { state: JobState; output?: object },
  file?: string,
) {
  const created = mmt(createdAt);
  await s.app.get(TransactionRunner).run(async (tx) => {
    await s.app.get(ExportsRepository).insert(
      tx,
      {
        id: exportId,
        requested_by_user_id: user,
        kind: ExportKind.BOOKING_QR_POSTER,
        key: null,
        format: ExportFormat.PDF,
        query: {},
        branch_id: FIXTURE_IDS.branches.B1,
        size: ExportSize.A5,
        language: 1,
        row_count: 5001,
        requested_at: created,
        business_date: createdAt.slice(0, 10),
      },
      created,
    );
  });
  await jobRow(boss, 'export.run', job.state, {
    id: exportId,
    ...(job.output === undefined ? {} : { output: job.output }),
  });
  if (file !== undefined) {
    await attachmentRow(s.prisma, {
      id: id(Number(exportId.slice(-12)) + 100),
      entityType: 'exports',
      entityId: exportId,
      uploadedAt: mmt(file),
      uploadedBy: user,
      ext: 'csv',
    });
  }
}

beforeAll(async () => {
  s = await seededApp(clock, {
    overrides: [{ provide: StorageService, useValue: new InMemoryStorageService() }],
  });
  boss = await ownerBoss(s.db.ownerUrl);
  cookie = (await s.signIn('E001')).cookie;
  await seed(DONE, KZ, '2026-10-05T11:00:00', done, '2026-10-05T11:00:00');
  await seed(EARLY, KZ, '2026-10-05T08:00:00', failed);
  await seed(OLD, KZ, '2026-10-04T10:00:00', failed);
  await seed(OTHER, KA, '2026-10-05T11:10:00', done, '2026-10-05T11:10:00');
  await seed(RUNNING, KZ, '2026-10-04T09:00:00', { state: 'active' });
});
afterAll(async () => {
  await boss.stop({ graceful: false });
  await s.close();
});
const get = (path: string, as = cookie) => s.http.get(`/api/v1${path}`).set('Cookie', as);

describe('add-data-export - My exports (P8.EXP.02 / 03)', () => {
  it("Own list at 11:30 AM: the 11:00 and 8:00 exports, newest first; the 25-hour-old and the other user's are absent", async () => {
    const res = await get('/exports');
    expect(res.status).toBe(200);
    const ids = (res.body as { items: { id: string }[] }).items.map((item) => item.id);
    expect(ids).toStrictEqual([DONE, EARLY]);
  });

  it('Completed detail: size, completed_at and expires_at from the file', async () => {
    const res = await get(`/exports/${DONE}`);
    expect(res.body).toMatchObject({
      status: 'completed',
      row_count: 5001,
      completed_at: '2026-10-05T11:00:00+06:30',
      expires_at: '2026-10-06T11:00:00+06:30',
    });
  });

  it("A failed export shows its code from the job; someone else's and an expired one are 404", async () => {
    expect((await get(`/exports/${EARLY}`)).body).toMatchObject({
      status: 'failed',
      error_code: 'export_too_large',
    });
    expect((await get(`/exports/${OTHER}`)).status).toBe(404);
    expect((await get(`/exports/${OLD}`)).status).toBe(404);
  });

  it('A job that waited in the queue: listed at 10:45 PM and at 11:00:00 PM, not at 11:00:01 PM', async () => {
    await seed(WAITED, KZ, '2026-10-05T22:30:00', done, '2026-10-05T23:00:00');
    const listed = async (at: string) => {
      clock.set(mmt(at));
      const res = await get('/exports');
      return (res.body as { items: { id: string }[] }).items.some((item) => item.id === WAITED);
    };
    expect(await listed('2026-10-06T22:45:00')).toBe(true);
    expect(await listed('2026-10-06T23:00:00')).toBe(true);
    expect(await listed('2026-10-06T23:00:01')).toBe(false);
    clock.set(mmt('2026-10-05T11:30:00'));
  });
});

describe('add-data-export - the link (P8.EXP.04)', () => {
  it("a completed export answers 200 with a link of 5 minutes; a running one 409; another user's 404", async () => {
    const ok = await get(`/exports/${DONE}/url`);
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ expires_at: '2026-10-05T11:35:00+06:30' });
    expect((await get(`/exports/${RUNNING}/url`)).status).toBe(409);
    expect((await get(`/exports/${OTHER}/url`)).status).toBe(404);
  });

  it('rights are re-checked: a requester without a website right gets 403 for a completed export', async () => {
    const lost = await createPerson(s.prisma, await testCompany(s.prisma));
    const { token } = await openSession(s.prisma, lost.userId, { at: clock.now() });
    await seed(LOST, lost.userId, '2026-10-05T11:00:00', done, '2026-10-05T11:00:00');
    expect((await get(`/exports/${LOST}/url`, cookieOf(token))).status).toBe(403);
  });

  it('the file of an attachment of an export is not readable through P8.ATT (404)', async () => {
    const file = await s.prisma.attachments.findFirstOrThrow({
      where: { entity_type: 'exports', entity_id: DONE },
      select: { id: true },
    });
    expect((await get(`/attachments/${file.id}/url`)).status).toBe(404);
  });
});
