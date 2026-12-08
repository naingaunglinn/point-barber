import { randomUUID } from 'node:crypto';

import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  IntegrityCheck,
  type IntegrityReport,
} from '../src/modules/platform/integrity/integrity-check.job.js';
import { InMemoryStorageService } from '../src/modules/platform/storage/in-memory-storage.service.js';
import { StorageService } from '../src/modules/platform/storage/storage.service.js';
import { attachmentRow, keyOf } from './builders/attachments.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-jobs-panel tasks 4.3, 4.5 and 4.7 — the reference check, the bucket check and the job (design D7 ·
// JP7 · JP8 · system design §3.1 (d) · ADR-014). Monday 05/Oct/2026, 5:00 AM MMT. The scenario rows of the
// brief; audit and notification rows the seed leaves are counted first, so the report is read as a delta.
const B = (n: number) => `0199a3f2-7c1e-7b3a-9d4e-0000000000b${n}`;
const GONE = '0199a3f2-7c1e-7b3a-9d4e-0000000000a0';
const D1 = '0199a3f2-7c1e-7b3a-9d4e-0000000000d1';
const C1 = '0199a3f2-7c1e-7b3a-9d4e-0000000000c1';

let s: SeededApp;
const storage = new InMemoryStorageService();
let baseline: IntegrityReport;
const run = () => s.app.get(IntegrityCheck).run();
const counts = async () => ({
  attachments: await s.prisma.attachments.count(),
  audit: await s.prisma.audit_events.count(),
  notifications: await s.prisma.notifications.count(),
  objects: storage.keys(),
});

async function notification(entityType: string | null, entityId: string | null, id = randomUUID()) {
  const type =
    (await s.prisma.notification_types.findFirst({ select: { id: true } })) ??
    (await s.prisma.notification_types.create({
      data: {
        id: randomUUID(),
        company_id: (await s.prisma.companies.findFirstOrThrow({ select: { id: true } })).id,
        code: 'job.failed',
        category: 6,
        default_recipient_rule: 1,
      },
      select: { id: true },
    }));
  await s.prisma.notifications.create({
    data: {
      id,
      user_id: FIXTURE_IDS.users.E001,
      notification_type_id: type.id,
      template_key: 'notification.test',
      entity_type: entityType,
      entity_id: entityId,
    },
  });
}

beforeAll(async () => {
  s = await seededApp(new Date('2026-10-05T05:00:00+06:30'), {
    overrides: [{ provide: StorageService, useValue: storage }],
  });
  baseline = await run();
  const company = (await s.prisma.companies.findFirstOrThrow({ select: { id: true } })).id;
  const rows: [number, string, string, boolean][] = [
    [1, 'site', company, true],
    [2, 'services', FIXTURE_IDS.services.HAIRCUT, true],
    [3, 'expenses', GONE, true],
    [4, 'services', FIXTURE_IDS.services.SHAVE, false],
    [5, 'exports', B(5), true],
  ];
  for (const [n, entityType, entityId, withObject] of rows) {
    const key = await attachmentRow(s.prisma, { id: B(n), entityType, entityId });
    if (withObject) await storage.put(key, Buffer.from('x'), 'image/png');
  }
  // b2's variants are not counted as objects without a row; c1 has no row at all.
  await storage.put(`att/2026/10/${B(2)}/w400.webp`, Buffer.from('x'), 'image/webp');
  await storage.put(`att/2026/10/${B(2)}/w800.webp`, Buffer.from('x'), 'image/webp');
  await storage.put(keyOf(C1), Buffer.from('x'), 'image/png');
  // b6: soft-deleted, its expense is gone — skipped.
  await attachmentRow(s.prisma, {
    id: B(6),
    entityType: 'expenses',
    entityId: GONE,
    deletedAt: new Date('2026-10-04T09:00:00+06:30'),
  });
  for (const [type, id] of [
    ['companies', company],
    ['branches', FIXTURE_IDS.branches.B1],
    ['services', FIXTURE_IDS.services.HAIRCUT],
    ['notifications', GONE],
  ] as const) {
    await s.prisma.audit_events.create({
      data: {
        id: randomUUID(),
        source: 1,
        action: 'test.reference',
        entity_type: type,
        entity_id: id,
      },
    });
  }
  await notification('bookings', GONE, D1);
  await notification(null, null);
});
afterAll(() => s.close());

describe('add-jobs-panel · integrity.check_weekly', () => {
  it('Scenario: the weekly check of the brief — counts, ids, log line, state and nothing changed', async () => {
    const before = await counts();
    s.logs.length = 0;
    const report = await run();
    // b5 points to `exports`, a table since DB Part 8 v1.3: checked, and dangling (no export row has its id).
    expect(report.attachments).toStrictEqual({
      checked: baseline.attachments.checked + 5,
      dangling: baseline.attachments.dangling + 2,
      unchecked: baseline.attachments.unchecked,
      object_missing: 1,
    });
    expect(report.audit_events.checked - baseline.audit_events.checked).toBe(3);
    expect(report.audit_events.unchecked - baseline.audit_events.unchecked).toBe(1);
    expect(report.notifications.dangling - baseline.notifications.dangling).toBe(1);
    expect(report.objects_without_row).toBe(1);
    expect(report.findings['attachments.dangling']).toContain(B(3));
    expect(report.findings['attachments.dangling']).toContain(B(5));
    expect(report.findings['attachments.dangling']).not.toContain(B(6));
    expect(report.findings['notifications.dangling']).toContain(D1);
    expect(report.findings['attachments.object_missing']).toStrictEqual([B(4)]);
    expect(report.findings['objects_without_row']).toStrictEqual([C1]);
    const line = s.logs.find((entry) => entry.msg === 'integrity check');
    expect(line).toMatchObject({ level: 40, job: 'integrity.check_weekly' });
    expect(await counts()).toStrictEqual(before);
  });

  it('Scenario: 45 dangling rows are counted exactly and 20 ids are listed', async () => {
    const before = (await run()).notifications.dangling;
    const { notification_type_id } = await s.prisma.notifications.findFirstOrThrow();
    await s.prisma.notifications.createMany({
      data: Array.from({ length: 45 }, () => ({
        id: randomUUID(),
        user_id: FIXTURE_IDS.users.E001,
        notification_type_id,
        template_key: 'notification.test',
        entity_type: 'bookings',
        entity_id: randomUUID(),
      })),
    });
    const report = await run();
    expect(report.notifications.dangling).toBe(before + 45);
    expect(report.findings['notifications.dangling']).toHaveLength(20);
  });
});

describe('add-jobs-panel · the bucket check', () => {
  it('Scenario: a timeout on a HEAD throws and counts nothing as missing', async () => {
    storage.failOn(keyOf(B(1)));
    await expect(run()).rejects.toThrow(/timeout on/);
    storage.healAll();
  });

  it('Scenario: a clean week logs info', async () => {
    // b5 too: its export row does not exist, so it dangles now that `exports` is a checked table.
    await s.prisma.attachments.updateMany({
      where: { id: { in: [B(3), B(4), B(5)] } },
      data: { deleted_at: new Date('2026-10-05T04:00:00+06:30') },
    });
    await storage.delete(keyOf(C1));
    await s.prisma.notifications.deleteMany({ where: { entity_type: 'bookings' } }); // hard-delete: CG-TEST-09
    s.logs.length = 0;
    const report = await run();
    expect(report.attachments.object_missing).toBe(0);
    expect(report.objects_without_row).toBe(0);
    expect(
      Object.keys(report.findings).filter((name) => name.startsWith('attachments')),
    ).toStrictEqual([]);
    // info without findings, warn with them (JP7) — whatever the seed's own audit rows add.
    const found = Object.keys(report.findings).length > 0;
    expect(s.logs.find((entry) => entry.msg === 'integrity check')).toMatchObject({
      level: found ? 40 : 30,
    });
  });
});
