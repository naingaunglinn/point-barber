import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';

import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { TransactionRunner } from '../src/common/database/transaction-runner.js';
import { Jobs } from '../src/modules/platform/index.js';
import { Notifications } from '../src/modules/platform/notifications/notifications.js';
import { NotificationTriggers } from '../src/modules/platform/notifications/notification-triggers.js';
import { ReceiptRenderHandler } from '../src/modules/sales/receipts/receipt-render.handler.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-notifications-inbox task 5.2 — spec "A job that fails on its last attempt raises `job.failed`" ·
// D-NTF-03 · D9. `receipt.render` (retry limit 2) is made to throw: no row after attempts 1 and 2, one row for
// U Kyaw Zin (the only holder of `settings.update` at company scope) after attempt 3, none for Ma Hnin.
// `sync.code_tables` (retry limit 3) gives attempts = 4; `email.send` is a "–" row and gives none.
const U = FIXTURE_IDS.users;
let t: SeededApp;

const rowsOf = (userId: string) =>
  t.prisma.notifications.findMany({
    where: { user_id: userId, notification_types: { code: 'job.failed' } },
  });

beforeAll(async () => {
  t = await startSeededApp({ jobs: true });
}, 90_000);
afterAll(async () => {
  await t.close();
});

describe('add-notifications-inbox · job.failed', () => {
  it('receipt.render failing 3 times raises one row for U Kyaw Zin, none after attempts 1 and 2', async () => {
    let attempts = 0;
    vi.spyOn(t.app.get(ReceiptRenderHandler), 'handle').mockImplementation(() => {
      attempts += 1;
      return Promise.reject(new Error('render down (test)'));
    });
    const jobId = await t.app
      .get(TransactionRunner)
      .run((tx) =>
        t.app
          .get(Jobs)
          .send(tx, 'receipt.render', { entity_type: 'sales', entity_id: randomUUID() }),
      );
    expect(jobId).not.toBeNull();
    const state = async () => {
      const rows = await t.prisma.$queryRaw<{ state: string; retry_count: number }[]>`
        SELECT state::text AS state, retry_count FROM pgboss.job WHERE id = ${jobId}::uuid`;
      return rows[0];
    };
    const end = Date.now() + 55_000;
    for (let job = await state(); job?.state !== 'failed'; job = await state()) {
      if (Date.now() > end) throw new Error(`job still ${JSON.stringify(job)}`);
      if (job?.state === 'retry') expect(await rowsOf(U.E001)).toHaveLength(0);
      await sleep(250);
    }
    expect(attempts).toBe(3);
    const rows = await rowsOf(U.E001);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.payload).toMatchObject({
      job_name: 'receipt.render',
      job_id: jobId,
      attempts: 3,
      occurrence: `job:${jobId}`,
    });
    expect(await rowsOf(U.E002)).toHaveLength(0);
  }, 70_000);

  it('sync.code_tables gives attempts = 4, and a repeated dead letter adds no second row', async () => {
    const triggers = t.app.get(NotificationTriggers);
    const job = { queue: 'sync.code_tables', job_id: randomUUID(), retry_limit: 3 };
    const before = (await rowsOf(U.E001)).length;
    await triggers.jobFailed(job);
    await triggers.jobFailed(job);
    const rows = await rowsOf(U.E001);
    expect(rows).toHaveLength(before + 1);
    expect(rows.at(-1)?.payload).toMatchObject({
      job_name: 'sync.code_tables',
      job_id: job.job_id,
      attempts: 4,
    });
  });

  it('with settings.update unticked on the Admin role the company admin still receives job.failed', async () => {
    const role = await t.prisma.roles.findFirstOrThrow({ where: { name_en: 'Admin' } });
    const permission = await t.prisma.permissions.findFirstOrThrow({
      where: { code: 'settings.update' },
    });
    const link = await t.prisma.role_permissions.findFirstOrThrow({
      where: { role_id: role.id, permission_id: permission.id },
    });
    const job = { queue: 'receipt.render', job_id: randomUUID(), retry_limit: 2 };
    // hard-delete: CG-TEST-09 — untick the code, ticked back in the finally below
    await t.prisma.role_permissions.delete({ where: { id: link.id } });
    try {
      await t.app.get(NotificationTriggers).jobFailed(job);
    } finally {
      await t.prisma.role_permissions.create({ data: link });
    }
    const rows = (await rowsOf(U.E001)).filter((row) =>
      JSON.stringify(row.payload).includes(job.job_id),
    );
    expect(rows).toHaveLength(1);
  });

  it('an emit that throws does not hide the job error: the job still ends failed with the handler error', async () => {
    const emit = vi
      .spyOn(t.app.get(Notifications), 'emit')
      .mockRejectedValue(new Error('emit down (test)'));
    vi.spyOn(t.app.get(ReceiptRenderHandler), 'handle').mockImplementation(() =>
      Promise.reject(new Error('render down (test)')),
    );
    try {
      const jobId = await t.app
        .get(TransactionRunner)
        .run((tx) =>
          t.app
            .get(Jobs)
            .send(tx, 'receipt.render', { entity_type: 'sales', entity_id: randomUUID() }),
        );
      const state = async () => {
        const found = await t.prisma.$queryRaw<{ state: string; output: unknown }[]>`
          SELECT state::text AS state, output FROM pgboss.job WHERE id = ${jobId}::uuid`;
        return found[0];
      };
      const end = Date.now() + 55_000;
      for (let job = await state(); job?.state !== 'failed'; job = await state()) {
        if (Date.now() > end) throw new Error(`job still ${JSON.stringify(job)}`);
        await sleep(250);
      }
      expect(emit).toHaveBeenCalledTimes(1);
      expect(JSON.stringify((await state())?.output)).toContain('render down (test)');
    } finally {
      emit.mockRestore();
    }
  }, 70_000);

  it('email.send, a "–" row of the ADR-002 table, raises nothing', async () => {
    const before = (await rowsOf(U.E001)).length;
    await t.app
      .get(NotificationTriggers)
      .jobFailed({ queue: 'email.send', job_id: randomUUID(), retry_limit: 3 });
    expect(await rowsOf(U.E001)).toHaveLength(before);
  });
});
