import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { InMemoryStorageService } from '../src/modules/platform/storage/in-memory-storage.service.js';
import { StorageService } from '../src/modules/platform/storage/storage.service.js';
import { ExportsPurge } from '../src/modules/platform/attachments/exports-purge.job.js';
import { attachmentRow, exportFile, keyOf } from './builders/attachments.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-jobs-panel tasks 3.1 / 3.2 — "Export files older than 24 hours are removed by the hourly job" and
// "exports.purge touches only export files and can be run twice" (P8-RULE-08 · D-DAT-02 · ADR-002).
// Monday 05/Oct/2026, 11:00 AM MMT; export files of Ko Aung uploaded 04/Oct 10:59:59 / 11:00:00 / 11:00:01.
const mmt = (local: string) => new Date(`${local}+06:30`);
const NOW = mmt('2026-10-05T11:00:00');
const E1 = '0199a3f2-7c1e-7b3a-9d4e-0000000000e1';
const E2 = '0199a3f2-7c1e-7b3a-9d4e-0000000000e2';
const E3 = '0199a3f2-7c1e-7b3a-9d4e-0000000000e3';
const E4 = '0199a3f2-7c1e-7b3a-9d4e-0000000000e4';
const EXPENSE = '0199a3f2-7c1e-7b3a-9d4e-0000000000f1';
const RECEIPT = '0199a3f2-7c1e-7b3a-9d4e-0000000000f2';

let s: SeededApp;
const storage = new InMemoryStorageService();
beforeAll(async () => {
  s = await seededApp(NOW, { overrides: [{ provide: StorageService, useValue: storage }] });
  for (const [id, at] of [
    [E1, '2026-10-04T10:59:59'],
    [E2, '2026-10-04T11:00:00'],
    [E3, '2026-10-04T11:00:01'],
  ] as const) {
    await storage.put(await exportFile(s.prisma, id, mmt(at)), Buffer.from('a,b'), 'text/csv');
  }
});
afterAll(() => s.close());

const purge = (at: Date) => s.app.get(ExportsPurge).run(at);
const row = (id: string) =>
  s.prisma.attachments.findUniqueOrThrow({
    where: { id },
    select: { deleted_at: true, deleted_by_user_id: true },
  });
const exportKeys = () => storage.keys().filter((key) => key.endsWith('.csv'));

describe('add-jobs-panel · exports.purge', () => {
  it('Scenario: only the file older than 24 hours is removed at 11:00 AM', async () => {
    await purge(NOW);
    expect(await row(E1)).toStrictEqual({ deleted_at: NOW, deleted_by_user_id: null });
    expect((await row(E2)).deleted_at).toBeNull();
    expect((await row(E3)).deleted_at).toBeNull();
    expect(exportKeys()).toStrictEqual([keyOf(E2, 'csv'), keyOf(E3, 'csv')]);
  });

  it('Scenario: at 12:00 PM the other two are removed', async () => {
    const noon = mmt('2026-10-05T12:00:00');
    await purge(noon);
    expect((await row(E2)).deleted_at).toStrictEqual(noon);
    expect((await row(E3)).deleted_at).toStrictEqual(noon);
    expect(exportKeys()).toStrictEqual([]);
  });

  it('Scenario: no file older than 24 hours changes nothing', async () => {
    const before = await row(E1);
    await purge(mmt('2026-10-05T12:00:30'));
    expect(await row(E1)).toStrictEqual(before);
  });
});

describe('add-jobs-panel · exports.purge touches only export files and can be run twice', () => {
  it('Scenario: an expense receipt and a receipt PDF of 01/Oct stay live', async () => {
    const old = mmt('2026-10-01T09:00:00');
    await storage.put(
      await attachmentRow(s.prisma, {
        id: EXPENSE,
        entityType: 'expenses',
        entityId: EXPENSE,
        uploadedAt: old,
      }),
      Buffer.from('x'),
      'image/png',
    );
    await storage.put(
      await attachmentRow(s.prisma, {
        id: RECEIPT,
        entityType: 'sales',
        entityId: RECEIPT,
        uploadedAt: old,
      }),
      Buffer.from('x'),
      'image/png',
    );
    await purge(mmt('2026-10-05T13:00:00'));
    expect((await row(EXPENSE)).deleted_at).toBeNull();
    expect((await row(RECEIPT)).deleted_at).toBeNull();
    expect(storage.keys()).toContain(keyOf(EXPENSE));
  });

  it('Scenario: a timeout on one object fails the job, the retry deletes it and keeps deleted_at', async () => {
    const old = mmt('2026-10-04T08:00:00');
    const e1 = await exportFile(s.prisma, E4, old);
    await storage.put(e1, Buffer.from('a'), 'text/csv');
    storage.failOn(e1);
    const first = mmt('2026-10-05T14:00:00');
    await expect(purge(first)).rejects.toThrow(/1 object delete\(s\) failed/);
    expect((await row(E4)).deleted_at).toStrictEqual(first);
    expect(storage.keys()).toContain(e1);

    storage.healAll();
    await purge(mmt('2026-10-05T15:00:00'));
    expect(storage.keys()).not.toContain(e1);
    expect((await row(E4)).deleted_at).toStrictEqual(first);
  });

  it('Scenario: two runs 30 seconds apart change nothing the second time', async () => {
    const rows = () =>
      s.prisma.attachments.findMany({
        orderBy: { id: 'asc' },
        select: { id: true, deleted_at: true },
      });
    const before = await rows();
    const keys = storage.keys();
    await purge(mmt('2026-10-05T15:00:30'));
    expect(await rows()).toStrictEqual(before);
    expect(storage.keys()).toStrictEqual(keys);
  });
});
