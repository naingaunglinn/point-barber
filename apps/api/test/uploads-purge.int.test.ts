import { randomUUID } from 'node:crypto';

import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { UploadsPurge } from '../src/modules/platform/attachments/uploads-purge.job.js';
import { InMemoryStorageService } from '../src/modules/platform/storage/in-memory-storage.service.js';
import { StorageService } from '../src/modules/platform/storage/storage.service.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-attachments-upload tasks 6.1 / 6.2 — "The hourly purge removes staging files nobody linked and the objects
// of deleted files" (P8-RULE-03 purge · P8-RULE-18 · ADR-014 decision 5 · D11): step 1 soft-deletes a staging row
// older than 24 hours as the system, step 2 deletes the objects of every row soft-deleted within 30 days. The
// clock is the run time passed to the job. Ko Aung uploaded at 10:05 AM on 05/Oct/2026.
const { users } = FIXTURE_IDS;
const mmt = (local: string) => new Date(`${local}+06:30`);
const storage = new InMemoryStorageService();
let s: SeededApp;
let companyId: string;

const keys = (id: string) => ({
  original: `att/2026/10/${id}/original.png`,
  w400: `att/2026/10/${id}/w400.webp`,
  w800: `att/2026/10/${id}/w800.webp`,
  w1600: `att/2026/10/${id}/w1600.webp`,
});

/** A row and its stored objects (the original and the w400 variant of an image). */
async function file(opts: {
  at: string;
  entity?: { type: string; id: string };
  deleted?: { at: string; by: string | null };
}): Promise<string> {
  const id = randomUUID();
  const entity = opts.entity ?? { type: 'uploads', id: users.E004 };
  await s.prisma.attachments.create({
    data: {
      id,
      company_id: companyId,
      entity_type: entity.type,
      entity_id: entity.id,
      kind: 2,
      storage_key: keys(id).original,
      file_name: 'logo-a.png',
      mime_type: 'image/png',
      size_bytes: 1_000n,
      uploaded_by_user_id: users.E004,
      uploaded_at: mmt(opts.at),
      image_width: 600,
      image_height: 600,
      ...(opts.deleted === undefined
        ? {}
        : { deleted_at: mmt(opts.deleted.at), deleted_by_user_id: opts.deleted.by }),
    },
  });
  await storage.put(keys(id).original, Buffer.from('o'), 'image/png');
  await storage.put(keys(id).w400, Buffer.from('w'), 'image/webp');
  return id;
}
const row = (id: string) =>
  s.prisma.attachments.findUniqueOrThrow({
    where: { id },
    select: { deleted_at: true, deleted_by_user_id: true },
  });
const present = (id: string) => storage.keys().filter((key) => key.includes(`/${id}/`));
const purge = (at: string) => s.app.get(UploadsPurge).run(mmt(at));

beforeAll(async () => {
  s = await seededApp(mmt('2026-10-06T10:00:00'), {
    overrides: [{ provide: StorageService, useValue: storage }],
  });
  companyId = (await s.prisma.companies.findFirstOrThrow({ select: { id: true } })).id;
}, 90_000);
afterAll(() => s.close());

describe('add-attachments-upload · data-management · uploads.purge', () => {
  it('Scenario: A file nobody used — kept at 10:00 AM (23 h 55 min), deleted at 11:00 AM with its objects', async () => {
    const a = await file({ at: '2026-10-05T10:05:00' });
    await purge('2026-10-06T10:00:00');
    expect((await row(a)).deleted_at).toBeNull();
    expect(present(a)).toHaveLength(2);
    await purge('2026-10-06T11:00:00');
    expect(await row(a)).toStrictEqual({
      deleted_at: mmt('2026-10-06T11:00:00'),
      deleted_by_user_id: null,
    });
    expect(present(a)).toStrictEqual([]);
  });

  it('Scenario: A linked file is left alone, however old', async () => {
    const r = await file({
      at: '2026-09-05T10:00:00',
      entity: { type: 'expenses', id: randomUUID() },
    });
    await purge('2026-10-06T11:00:00');
    expect((await row(r)).deleted_at).toBeNull();
    expect(present(r)).toHaveLength(2);
  });

  it('Scenario: The objects of a file a person removed go, the row keeps who removed it', async () => {
    const a2 = await file({
      at: '2026-10-05T10:05:00',
      deleted: { at: '2026-10-05T10:30:00', by: users.E004 },
    });
    await purge('2026-10-05T11:00:00');
    expect(present(a2)).toStrictEqual([]);
    expect(await row(a2)).toStrictEqual({
      deleted_at: mmt('2026-10-05T10:30:00'),
      deleted_by_user_id: users.E004,
    });
  });

  it('Scenario: A replaced logo’s objects go while the new logo’s stay', async () => {
    const entity = { type: 'companies', id: companyId };
    const a = await file({
      at: '2026-10-01T10:00:00',
      entity,
      deleted: { at: '2026-10-05T10:00:00', by: null },
    });
    const b = await file({ at: '2026-10-05T10:00:00', entity });
    await purge('2026-10-06T11:00:00');
    expect(present(a)).toStrictEqual([]);
    expect(present(b)).toHaveLength(2);
  });

  it('Scenario: Running twice — nothing changes and the run succeeds', async () => {
    const a = await file({ at: '2026-10-05T09:00:00' });
    expect((await purge('2026-10-06T12:00:00')).soft_deleted).toBeGreaterThanOrEqual(1);
    const stamp = await row(a);
    expect(await purge('2026-10-06T12:30:00')).toMatchObject({ soft_deleted: 0 });
    expect(await row(a)).toStrictEqual(stamp);
  });

  it('Scenario: One object cannot be deleted — the others go, the run fails, the next run deletes it', async () => {
    const [x, y, z] = [
      await file({ at: '2026-10-05T09:00:00', deleted: { at: '2026-10-05T09:30:00', by: null } }),
      await file({ at: '2026-10-05T09:00:00', deleted: { at: '2026-10-05T09:30:00', by: null } }),
      await file({ at: '2026-10-05T09:00:00', deleted: { at: '2026-10-05T09:30:00', by: null } }),
    ] as [string, string, string];
    const real = storage.delete.bind(storage);
    const spy = vi
      .spyOn(storage, 'delete')
      .mockImplementation((key) =>
        key.includes(`/${y}/`) ? Promise.reject(new Error('bucket')) : real(key),
      );
    await expect(purge('2026-10-06T13:00:00')).rejects.toThrow(/uploads\.purge/);
    expect([present(x), present(z)]).toStrictEqual([[], []]);
    expect(present(y)).toHaveLength(2);
    spy.mockRestore();
    await purge('2026-10-06T14:00:00');
    expect(present(y)).toStrictEqual([]);
  });

  it('Scenario: A recovered file is skipped — its deleted_at is cleared, so its objects stay', async () => {
    const x = await file({
      at: '2026-09-25T10:00:00',
      entity: { type: 'expenses', id: randomUUID() },
    });
    await purge('2026-10-06T15:00:00');
    expect(present(x)).toHaveLength(2);
  });

  it('Scenario: A recovery window — a row deleted 31 days ago is not looked at again', async () => {
    const old = await file({
      at: '2026-08-30T10:00:00',
      deleted: { at: '2026-09-05T10:00:00', by: users.E004 },
    });
    await purge('2026-10-06T16:00:00');
    expect(present(old)).toHaveLength(2);
  });
});
