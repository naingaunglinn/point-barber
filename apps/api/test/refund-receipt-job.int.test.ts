import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';

import { RefundKind } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import {
  Audit,
  DocumentRenderer,
  InMemoryDocumentRenderer,
  InMemoryStorageService,
  type PdfPage,
  type RenderPriority,
  StorageService,
} from '../src/modules/platform/index.js';
import { mmt } from './builders/report-scenario.js';
import { saleA } from './helpers/refund-sales.js';
import type { SeededApp } from './helpers/seeded.js';
import { seededApp } from './helpers/seeded.js';
import { type WalkinHttp, walkinHttp } from './helpers/walkin-http.js';

// add-refunds task 4.3 — the `receipt.render` job of a refund (spec "The refund receipt is rendered by the
// receipt.render job inside the refund's transaction" · P4-RULE-18 · ADR-002 · ADR-013 decision 8 · RO-1):
// one job per refund and none for a refusal or a rollback; three attempts, then the refund stays and
// `format=pdf` renders on demand; the stored files are uploaded by the refunder. B3, 05/Oct/2026, 3:15 PM.
const { users } = FIXTURE_IDS;

/** `jobDown` fails the background renders (the job's) and leaves the interactive ones (a request's). */
class SwitchRenderer extends InMemoryDocumentRenderer {
  jobDown = false;
  override renderPdf(html: string, page: PdfPage, priority?: RenderPriority): Promise<Buffer> {
    if (this.jobDown && priority !== 'interactive')
      return Promise.reject(new Error('renderer down (test)'));
    return super.renderPdf(html, page);
  }
}

const renderer = new SwitchRenderer();
let s: SeededApp;
let api: WalkinHttp;
let cash: string;

beforeAll(async () => {
  s = await seededApp(mmt('2026-10-05', '15:15'), {
    jobs: true,
    overrides: [
      { provide: StorageService, useValue: new InMemoryStorageService() },
      { provide: DocumentRenderer, useValue: renderer },
    ],
  });
  api = walkinHttp(s);
  cash = (await s.prisma.payment_methods.findFirstOrThrow({ where: { code: 'CASH' } })).id;
}, 120_000);
afterAll(() => s.close());

interface JobState {
  readonly state: string;
  readonly retry_count: number;
}
const jobsOf = (entityId?: string) =>
  s.prisma.$queryRaw<JobState[]>`
    SELECT state::text AS state, retry_count FROM pgboss.job
     WHERE name = 'receipt.render' AND data->>'entity_type' = 'refunds'
       AND (${entityId ?? null}::text IS NULL OR data->>'entity_id' = ${entityId ?? null}::text)`;
async function settled(entityId: string): Promise<JobState> {
  const deadline = Date.now() + 45_000;
  for (;;) {
    const [row] = await jobsOf(entityId);
    if (row !== undefined && ['completed', 'failed'].includes(row.state)) return row;
    if (Date.now() > deadline) throw new Error(`job of ${entityId}: ${row?.state ?? 'none'}`);
    await sleep(250);
  }
}
const stored = (entityId: string) =>
  s.prisma.attachments.findMany({
    where: { entity_type: 'refunds', entity_id: entityId },
    select: { mime_type: true, uploaded_by_user_id: true },
    orderBy: { mime_type: 'asc' },
  });
const body = (saleId: string, line: string, amount: number, reason = 'Customer unhappy') => ({
  sale_id: saleId,
  kind: RefundKind.SALE_REFUND,
  payment_method_id: cash,
  reason,
  items: [{ sale_item_id: line, amount }],
});

describe('receipt.render of a refund (task 4.3)', () => {
  it('Scenario: Enqueued with the refund — one job, run once, PDF and PNG uploaded by the refunder', async () => {
    const a = await saleA(s.prisma);
    const res = await api.post(
      'E001',
      '/refunds',
      body(a.saleId, a.items[1]!, 3_000),
      randomUUID(),
    );
    expect(res.status).toBe(201);
    expect(await jobsOf(res.body.id)).toHaveLength(1);
    expect((await settled(res.body.id)).state).toBe('completed');
    expect(await stored(res.body.id)).toStrictEqual([
      { mime_type: 'application/pdf', uploaded_by_user_id: users.E001 },
      { mime_type: 'image/png', uploaded_by_user_id: users.E001 },
    ]);
  }, 60_000);

  it('Scenario: A refusal creates none — 422 over the line limit leaves the job count unchanged', async () => {
    const a = await saleA(s.prisma);
    const before = (await jobsOf()).length;
    const res = await api.post(
      'E001',
      '/refunds',
      body(a.saleId, a.items[1]!, 3_001),
      randomUUID(),
    );
    expect(res.status).toBe(422);
    expect((await jobsOf()).length).toBe(before);
  });

  it('a rolled-back refund leaves no job (the audit step fails after the job is sent)', async () => {
    const a = await saleA(s.prisma);
    const before = (await jobsOf()).length;
    const spy = vi.spyOn(s.app.get(Audit), 'emit').mockRejectedValueOnce(new Error('audit down'));
    const res = await api.post(
      'E001',
      '/refunds',
      body(a.saleId, a.items[1]!, 3_000),
      randomUUID(),
    );
    spy.mockRestore();
    expect(res.status).toBe(500);
    expect(await s.prisma.refunds.count({ where: { sale_id: a.saleId } })).toBe(0);
    expect((await jobsOf()).length).toBe(before);
  });

  it('Scenario: The renderer is down — 3 attempts, the refund stays, format=pdf renders on demand', async () => {
    renderer.jobDown = true;
    const a = await saleA(s.prisma);
    const res = await api.post(
      'E001',
      '/refunds',
      body(a.saleId, a.items[1]!, 3_000),
      randomUUID(),
    );
    const failed = await settled(res.body.id);
    renderer.jobDown = false;
    expect([failed.state, failed.retry_count]).toStrictEqual(['failed', 2]);
    expect(await s.prisma.refunds.count({ where: { id: res.body.id } })).toBe(1);
    expect(await stored(res.body.id)).toHaveLength(0);
    const pdf = await api.get('E004', `/refunds/${res.body.id}/receipt?format=pdf`);
    expect(pdf.status).toBe(200);
    expect(await stored(res.body.id)).toHaveLength(2);
  }, 90_000);
});
