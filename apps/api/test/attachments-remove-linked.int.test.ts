import { randomUUID } from 'node:crypto';

import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { TransactionRunner } from '../src/common/database/transaction-runner.js';
import { RequestContext } from '../src/common/http/request-context.js';
import { Attachments } from '../src/modules/platform/index.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// change-home-page-design task 2.4 (design D4) — `Attachments.removeLinked`, the system removal of linked images
// of one entity (a gallery photo a save leaves out): D-DAT-05 soft delete with `deleted_by_user_id` NULL
// (`attachments_deleted_chk`), no per-row audit row, no remove policy, the caller's transaction decides
// (CG-TEST-03). Monday 05/Oct/2026 10:20 AM.
const ZIN = FIXTURE_IDS.users.E001;
const mmt = (local: string) => new Date(`${local}+06:30`);
const NOW = mmt('2026-10-05T10:20:00');
const ENTITY = { entity_type: 'removal_items', entity_id: randomUUID() };
const OTHER = { entity_type: 'removal_items', entity_id: randomUUID() };

let s: SeededApp;
let attachments: Attachments;
let runner: TransactionRunner;
let companyId: string;

const row = (id: string) => s.prisma.attachments.findUniqueOrThrow({ where: { id } });
const remove = (ids: string[], on = ENTITY) =>
  runner.run((tx) => attachments.removeLinked(tx, { ...on, ids }));

/** A live row of an entity (kind 2 = image, 1 = document), uploaded by U Kyaw Zin. */
async function insert(
  on: { entity_type: string; entity_id: string } = ENTITY,
  kind = 2,
): Promise<string> {
  const id = randomUUID();
  await s.prisma.attachments.create({
    data: {
      id,
      company_id: companyId,
      entity_type: on.entity_type,
      entity_id: on.entity_id,
      kind,
      storage_key: `att/2026/10/${id}/original.jpg`,
      file_name: 'gallery.jpg',
      mime_type: kind === 2 ? 'image/jpeg' : 'application/pdf',
      size_bytes: 1_000n,
      uploaded_by_user_id: ZIN,
      uploaded_at: mmt('2026-10-05T10:05:00'),
    },
  });
  return id;
}

beforeAll(async () => {
  s = await seededApp(NOW);
  attachments = s.app.get(Attachments);
  runner = s.app.get(TransactionRunner);
  companyId = (await s.prisma.companies.findFirstOrThrow({ select: { id: true } })).id;
}, 90_000);
afterAll(() => s.close());
afterEach(async () => {
  // hard-delete: CG-TEST-09 — the rows of one scenario must not reach the next
  await s.prisma.attachments.deleteMany({
    where: {
      entity_type: ENTITY.entity_type,
      entity_id: { in: [ENTITY.entity_id, OTHER.entity_id] },
    },
  });
});

describe('Attachments.removeLinked — the system removal', () => {
  it('Scenario: the given rows are soft-deleted by the system, the others stay live', async () => {
    const [g1, g2, g3] = [await insert(), await insert(), await insert()] as [
      string,
      string,
      string,
    ];
    expect(await remove([g2])).toStrictEqual([g2]);
    expect(await row(g2)).toMatchObject({ deleted_at: NOW, deleted_by_user_id: null });
    expect((await row(g1)).deleted_at).toBeNull();
    expect((await row(g3)).deleted_at).toBeNull();
  });

  it('Scenario: several ids come back in the order given; a repeated id is removed once', async () => {
    const [a, b] = [await insert(), await insert()] as [string, string];
    expect(await remove([b, a, b])).toStrictEqual([b, a]);
    for (const id of [a, b]) expect(await row(id)).toMatchObject({ deleted_at: NOW });
  });

  it('Scenario: an id of another entity, a document, an unknown id and a removed row are skipped', async () => {
    const mine = await insert();
    const elsewhere = await insert(OTHER);
    const document = await insert(ENTITY, 1);
    const gone = await insert();
    await s.prisma.attachments.update({
      where: { id: gone },
      data: { deleted_at: mmt('2026-10-04T09:00:00'), deleted_by_user_id: ZIN },
    });
    const unknown = randomUUID();
    expect(await remove([elsewhere, document, unknown, gone, mine])).toStrictEqual([mine]);
    expect((await row(elsewhere)).deleted_at).toBeNull();
    expect((await row(document)).deleted_at).toBeNull();
    expect(await row(gone)).toMatchObject({
      deleted_at: mmt('2026-10-04T09:00:00'),
      deleted_by_user_id: ZIN,
    });
  });

  it('Scenario: an empty list writes nothing; a second call is a no-op', async () => {
    const a = await insert();
    expect(await remove([])).toStrictEqual([]);
    expect(await remove([a])).toStrictEqual([a]);
    expect(await remove([a])).toStrictEqual([]);
  });

  it('Scenario: no attachment.remove audit row is written, with or without a request', async () => {
    const [a, b] = [await insert(), await insert()] as [string, string];
    await remove([a]);
    await RequestContext.run({ request_id: 'req-removal', user_id: ZIN }, () => remove([b]));
    expect(await s.prisma.audit_events.count({ where: { entity_id: { in: [a, b] } } })).toBe(0);
  });

  it('Scenario: the caller’s transaction decides — a rollback leaves the row live', async () => {
    const a = await insert();
    await expect(
      runner.run(async (tx) => {
        await attachments.removeLinked(tx, { ...ENTITY, ids: [a] });
        throw new Error('rolled back');
      }),
    ).rejects.toThrow('rolled back');
    expect((await row(a)).deleted_at).toBeNull();
  });
});
