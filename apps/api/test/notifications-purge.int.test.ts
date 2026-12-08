import { randomUUID } from 'node:crypto';

import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { TransactionRunner } from '../src/common/database/transaction-runner.js';
import { NotificationCatalogue } from '../src/modules/platform/notifications/notification-catalogue.js';
import { NotificationTypesSync } from '../src/modules/platform/notifications/notification-types-sync.js';
import { NotificationsPurge } from '../src/modules/platform/notifications/notifications-purge.job.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-notifications-inbox task 6.10 — "Rows older than 90 days are purged every night at 02:00" (D-NTF-02 ·
// P8-RULE-18 · ADR-002 · design D7): the cutoff is `now − 90 days` and strict, read and deleted rows go too, the
// work is done in batches of 5,000 and a second run finds nothing. Monday 05/Oct/2026, 02:00 AM MMT.
const U = FIXTURE_IDS.users;
const mmt = (local: string) => new Date(`${local}+06:30`);
const NOW = mmt('2026-10-05T02:00:00');

let t: SeededApp;
let typeId = '';
beforeAll(async () => {
  t = await startSeededApp({ now: NOW });
  t.app.get(NotificationCatalogue).use([
    {
      code: 'booking.new',
      category: 1,
      mandatory: false,
      recipient_rule: 3,
      template_key: 'notification.booking.new',
      link_pattern: null,
      toast: false,
      emitted_by: 'integration test',
    },
  ]);
  await t.app.get(TransactionRunner).run((tx) => t.app.get(NotificationTypesSync).run(tx));
  typeId = (await t.prisma.notification_types.findFirstOrThrow({ where: { code: 'booking.new' } }))
    .id;
});
afterAll(async () => {
  await t.close();
});
afterEach(async () => {
  // hard-delete: CG-TEST-09 — each scenario starts with no notification rows
  await t.prisma.notifications.deleteMany();
});

const data = (created: Date, extra: { read?: boolean; deleted?: boolean } = {}) => ({
  id: randomUUID(),
  user_id: U.E004,
  notification_type_id: typeId,
  template_key: 'notification.booking.new',
  payload: {},
  created_at: created,
  read_at: extra.read === true ? created : null,
  deleted_at: extra.deleted === true ? created : null,
});
const purge = () => t.app.get(NotificationsPurge).run(NOW);

describe('add-notifications-inbox · notifications.purge', () => {
  it('Scenario: The boundary at 02:00 on 05/Oct/2026 — only the row before 02:00:00 on 07/Jul goes', async () => {
    const before = data(mmt('2026-07-07T01:59:59'));
    const exactly = data(mmt('2026-07-07T02:00:00'));
    const after = data(mmt('2026-07-07T02:00:01'));
    await t.prisma.notifications.createMany({ data: [before, exactly, after] });
    expect(await purge()).toStrictEqual([1]);
    const left = await t.prisma.notifications.findMany({ select: { id: true } });
    expect(left.map((row) => row.id).sort()).toStrictEqual([exactly.id, after.id].sort());
  });

  it('Scenario: Read and deleted rows go too', async () => {
    await t.prisma.notifications.createMany({
      data: [
        data(mmt('2026-07-01T10:00:00'), { read: true }),
        data(mmt('2026-07-01T10:00:00'), { deleted: true }),
        data(mmt('2026-10-04T10:00:00')),
      ],
    });
    expect(await purge()).toStrictEqual([2]);
    expect(await t.prisma.notifications.count()).toBe(1);
  });

  it('Scenario: Batches — 12,000 old rows go in 5,000, 5,000 and 2,000; a second run deletes 0', async () => {
    const old = mmt('2026-06-01T10:00:00');
    await t.prisma.notifications.createMany({
      data: Array.from({ length: 12_000 }, () => data(old)),
    });
    await t.prisma.notifications.create({ data: data(mmt('2026-10-04T10:00:00')) });
    expect(await purge()).toStrictEqual([5000, 5000, 2000]);
    expect(await t.prisma.notifications.count()).toBe(1);
    expect(await purge()).toStrictEqual([]);
  }, 120_000);

  it('exactly one full batch is followed by a run that finds 0', async () => {
    const old = mmt('2026-06-01T10:00:00');
    await t.prisma.notifications.createMany({
      data: Array.from({ length: 5_000 }, () => data(old)),
    });
    expect(await purge()).toStrictEqual([5000]);
    expect(await t.prisma.notifications.count()).toBe(0);
  });
});
