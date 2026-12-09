import { ExportFormat, ExportKind, ExportSize } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import type { PgBoss } from 'pg-boss';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { TransactionRunner } from '../src/common/database/transaction-runner.js';
import { ExportsPurge } from '../src/modules/platform/attachments/exports-purge.job.js';
import { ExportsRepository } from '../src/modules/platform/repositories/exports.repository.js';
import { InMemoryStorageService } from '../src/modules/platform/storage/in-memory-storage.service.js';
import { StorageService } from '../src/modules/platform/storage/storage.service.js';
import { attachmentRow, keyOf } from './builders/attachments.js';
import { type JobState, jobRow, ownerBoss } from './builders/jobs.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-data-export task 3.8 - "A file and its exports row live 24 hours by one clock": exports.purge deletes the
// rows whose instant has passed after their files (owner EX9 = B). U Kyaw Zin's file was stored at 11:00 AM on
// 05/Oct; the row is made at 10:50 AM.
const mmt = (local: string) => new Date(`${local}+06:30`);
const KZ = FIXTURE_IDS.users.E001;
const id = (n: number) => `0199a3f2-7c1e-7b3a-9d4e-${String(n).padStart(12, '0')}`;
const [DONE, STALE, RUNNING, FRESH] = [1, 2, 3, 4].map(id) as [string, string, string, string];
const FILE = id(101);
const storage = new InMemoryStorageService();
let s: SeededApp;
let boss: PgBoss;

async function seed(exportId: string, createdAt: string, job: JobState) {
  const created = mmt(createdAt);
  await s.app.get(TransactionRunner).run((tx) =>
    s.app.get(ExportsRepository).insert(
      tx,
      {
        id: exportId,
        requested_by_user_id: KZ,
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
    ),
  );
  await jobRow(boss, 'export.run', job, { id: exportId });
}

beforeAll(async () => {
  s = await seededApp(mmt('2026-10-05T11:00:00'), {
    overrides: [{ provide: StorageService, useValue: storage }],
  });
  boss = await ownerBoss(s.db.ownerUrl);
  await seed(DONE, '2026-10-05T10:50:00', 'completed');
  const fileKey = await attachmentRow(s.prisma, {
    id: FILE,
    entityType: 'exports',
    entityId: DONE,
    uploadedAt: mmt('2026-10-05T11:00:00'),
    uploadedBy: KZ,
    ext: 'csv',
  });
  await storage.put(fileKey, Buffer.from('a,b'), 'text/csv');
  await seed(STALE, '2026-10-04T09:00:00', 'failed');
  await seed(RUNNING, '2026-10-04T09:00:00', 'active');
  await seed(FRESH, '2026-10-06T08:00:00', 'created');
}, 60_000);
afterAll(async () => {
  await boss.stop({ graceful: false });
  await s.close();
});

const purge = (at: Date) => s.app.get(ExportsPurge).run(at);
const rows = async () =>
  (await s.prisma.exports.findMany({ select: { id: true }, orderBy: { id: 'asc' } })).map(
    (row) => row.id,
  );
const file = () =>
  s.prisma.attachments.findUniqueOrThrow({ where: { id: FILE }, select: { deleted_at: true } });

describe('add-data-export - exports.purge deletes the rows with their files (task 3.8)', () => {
  it('Scenario: at exactly 24 hours the file and its row stay; an old row of a finished job goes, a running one stays', async () => {
    const result = await purge(mmt('2026-10-06T11:00:00'));
    expect(result).toMatchObject({ soft_deleted: 0, rows_deleted: 1 });
    expect((await file()).deleted_at).toBeNull();
    expect(storage.keys()).toContain(keyOf(FILE, 'csv'));
    expect(await rows()).toStrictEqual([DONE, RUNNING, FRESH]);
  });

  it('Scenario: at 12:00 PM on 06/Oct the file goes first, then its row; the running export and the young one stay', async () => {
    const noon = mmt('2026-10-06T12:00:00');
    const result = await purge(noon);
    expect(result).toMatchObject({ soft_deleted: 1, objects_deleted: 1, rows_deleted: 1 });
    expect((await file()).deleted_at).toStrictEqual(noon);
    expect(storage.keys()).not.toContain(keyOf(FILE, 'csv'));
    expect(await rows()).toStrictEqual([RUNNING, FRESH]);
  });

  it('Scenario: a second run changes nothing, and the running export goes once its job has finished', async () => {
    expect(await purge(mmt('2026-10-06T12:00:30'))).toMatchObject({ rows_deleted: 0 });
    await boss
      .getDb()
      .executeSql("UPDATE pgboss.job SET state = 'completed' WHERE id = $1::uuid", [RUNNING]);
    expect(await purge(mmt('2026-10-06T13:00:00'))).toMatchObject({ rows_deleted: 1 });
    expect(await rows()).toStrictEqual([FRESH]);
  });
});
