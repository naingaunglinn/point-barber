import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { UploadsPurge } from '../src/modules/platform/attachments/uploads-purge.job.js';
import { InMemoryStorageService } from '../src/modules/platform/storage/in-memory-storage.service.js';
import { StorageService } from '../src/modules/platform/storage/storage.service.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-employee-documents task 4.6 — "Live employee documents are never purged; the object of a removed document
// follows the hourly purge and the bucket's recovery window" (P8-RULE-03 purge · P8-RULE-18 · D-EMP-02 ·
// ADR-014 decision 5). `uploads.purge` runs with the injected run time; the rows are written directly, as the
// list tests do. U Kyaw Zin (E001) uploaded the files; Ko Naing (E009) is the employee with the old document.
const { users, employees } = FIXTURE_IDS;
const mmt = (local: string) => new Date(`${local}+06:30`);
const storage = new InMemoryStorageService();
let s: SeededApp;
let companyId: string;

const ID = (n: number) => `0199a3f2-0000-7000-8a00-${String(n).padStart(12, '0')}`;
const D1 = ID(201); // Ko Aung's nrc-front.pdf, uploaded 10:05, removed 10:40 on 05/Oct/2026
const D5 = ID(205); // Ko Naing's document of 05/Sep/2026, still live
const STAGING = ID(206); // nrc-front.pdf uploaded 10:05 on 05/Oct/2026 and never attached

const keyOf = (id: string, month: string) => `att/2026/${month}/${id}/original.pdf`;
const present = (id: string) => storage.keys().filter((key) => key.includes(`/${id}/`));
const row = (id: string) =>
  s.prisma.attachments.findUniqueOrThrow({
    where: { id },
    select: { deleted_at: true, deleted_by_user_id: true, entity_type: true },
  });
const purge = (at: string) => s.app.get(UploadsPurge).run(mmt(at));

async function document(opts: {
  id: string;
  month: string;
  at: string;
  entity: { type: 'employees' | 'uploads'; id: string };
  removedAt?: string;
}): Promise<void> {
  await s.prisma.attachments.create({
    data: {
      id: opts.id,
      company_id: companyId,
      entity_type: opts.entity.type,
      entity_id: opts.entity.id,
      kind: 1,
      storage_key: keyOf(opts.id, opts.month),
      file_name: 'nrc-front.pdf',
      mime_type: 'application/pdf',
      size_bytes: 153_600n,
      uploaded_by_user_id: users.E001,
      uploaded_at: mmt(opts.at),
      ...(opts.removedAt === undefined
        ? {}
        : { deleted_at: mmt(opts.removedAt), deleted_by_user_id: users.E001 }),
    },
  });
  await storage.put(keyOf(opts.id, opts.month), Buffer.from('%PDF'), 'application/pdf');
}

beforeAll(async () => {
  s = await seededApp(mmt('2026-10-05T10:05:00'), {
    overrides: [{ provide: StorageService, useValue: storage }],
  });
  companyId = (await s.prisma.companies.findFirstOrThrow({ select: { id: true } })).id;
  await document({
    id: D1,
    month: '10',
    at: '2026-10-05T10:05:00',
    entity: { type: 'employees', id: employees.E004 },
    removedAt: '2026-10-05T10:40:00',
  });
  await document({
    id: D5,
    month: '09',
    at: '2026-09-05T09:00:00',
    entity: { type: 'employees', id: employees.E009 },
  });
}, 90_000);
afterAll(() => s.close());

describe('add-employee-documents · data-management · uploads.purge and employee documents', () => {
  it("Scenario: A removed document's object goes at the next run (11:00 AM), the row keeps its removal", async () => {
    expect(present(D1)).toStrictEqual([keyOf(D1, '10')]);
    await purge('2026-10-05T11:00:00');
    expect(present(D1)).toStrictEqual([]);
    expect(await row(D1)).toStrictEqual({
      deleted_at: mmt('2026-10-05T10:40:00'),
      deleted_by_user_id: users.E001,
      entity_type: 'employees',
    });
  });

  it('Scenario: An old live document stays — Ko Naing’s 05/Sep file at 11:00 AM on 06/Oct/2026', async () => {
    await purge('2026-10-06T11:00:00');
    expect((await row(D5)).deleted_at).toBeNull();
    expect(present(D5)).toStrictEqual([keyOf(D5, '09')]);
  });

  it('Scenario: An unattached document file is staging — soft-deleted by the system, its object deleted', async () => {
    await document({
      id: STAGING,
      month: '10',
      at: '2026-10-05T10:05:00',
      entity: { type: 'uploads', id: users.E001 },
    });
    await purge('2026-10-06T11:00:00');
    expect(await row(STAGING)).toStrictEqual({
      deleted_at: mmt('2026-10-06T11:00:00'),
      deleted_by_user_id: null,
      entity_type: 'uploads',
    });
    expect(present(STAGING)).toStrictEqual([]);
  });
});
