import { createHash, randomUUID } from 'node:crypto';

import { RefundKind, receiptViewSchema } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import type { Response } from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  DocumentRenderer,
  InMemoryDocumentRenderer,
  InMemoryStorageService,
  StorageService,
} from '../src/modules/platform/index.js';
import { mmt } from './builders/report-scenario.js';
import { saleA, saleC } from './helpers/refund-sales.js';
import type { FixturePerson, SeededApp } from './helpers/seeded.js';
import { seededApp } from './helpers/seeded.js';
import { type WalkinHttp, walkinHttp } from './helpers/walkin-http.js';

// add-refunds tasks 4.1 and 4.4 — GET /v1/refunds/{id}/receipt with items, and the sale's own receipt left
// alone (spec "The refund receipt lists what was refunded" · "The sale shows its refunds" · P4.RCP.02 ·
// P4-RULE-18 · AD-RCPT-01 · D-VIS-08 · CG-TEST-04). B3, 05/Oct/2026, the refund at 3:15 PM by U Kyaw Zin;
// Ko Aung is in scope, Ko Htet (B1) is not. Storage and renderer are the in-memory fakes.
const { branches } = FIXTURE_IDS;
const AUNG = 'E004';
const HTET = 'E006';
const REASON = 'Customer unhappy with the shave';

let s: SeededApp;
let api: WalkinHttp;
let cash: string;

beforeAll(async () => {
  s = await seededApp(mmt('2026-10-05', '15:15'), {
    overrides: [
      { provide: StorageService, useValue: new InMemoryStorageService() },
      { provide: DocumentRenderer, useValue: new InMemoryDocumentRenderer() },
    ],
  });
  api = walkinHttp(s);
  cash = (await s.prisma.payment_methods.findFirstOrThrow({ where: { code: 'CASH' } })).id;
  // SC's change holds the October series at 1, so the first refund below is 00002.
  await s.prisma.receipt_counters.upsert({
    where: {
      branch_id_kind_receipt_year_receipt_month: {
        branch_id: branches.B3,
        kind: 2,
        receipt_year: 2026,
        receipt_month: 10,
      },
    },
    create: { branch_id: branches.B3, kind: 2, receipt_year: 2026, receipt_month: 10, last_seq: 1 },
    update: { last_seq: 1 },
  });
}, 120_000);
afterAll(() => s.close());

const refundOf = async (body: object) => {
  const res = await api.post('E001', '/refunds', body, randomUUID());
  expect(res.status).toBe(201);
  return res.body as { id: string; refund_receipt_number: string };
};
const binary = async (who: FixturePerson, path: string): Promise<Response> =>
  s.http
    .get(`/api/v1${path}`)
    .set('Cookie', await api.cookie(who))
    .buffer(true)
    .parse((res, done) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk: Buffer) => chunks.push(chunk));
      res.on('end', () => done(null, Buffer.concat(chunks)));
    });
const sha = (res: Response) =>
  createHash('sha256')
    .update(res.body as Buffer)
    .digest('hex');

describe('The refund receipt lists what was refunded (task 4.1)', () => {
  let shaveAndWash: { id: string; refund_receipt_number: string };
  let original: string;

  beforeAll(async () => {
    const a = await saleA(s.prisma);
    original = (await s.prisma.sales.findUniqueOrThrow({ where: { id: a.saleId } }))
      .receipt_number!;
    shaveAndWash = await refundOf({
      sale_id: a.saleId,
      kind: RefundKind.SALE_REFUND,
      payment_method_id: cash,
      reason: REASON,
      items: [
        { sale_item_id: a.items[1], amount: 3_000 },
        { sale_item_id: a.items[2], amount: 2_000 },
      ],
    });
  });

  it('Scenario: Items on the receipt — kind, number, original number, two English lines, 5,000 in Cash', async () => {
    const res = await api.get(AUNG, `/refunds/${shaveAndWash.id}/receipt?format=json`);
    expect(res.status).toBe(200);
    expect(receiptViewSchema.parse(res.body)).toMatchObject({
      kind: 'refund',
      number: 'B3-RF-2026-OCT-00002',
      original_number: original,
      lines: [
        { description_en: 'Shave', quantity: 1, unit_price_amount: 3_000, amount: 3_000 },
        { description_en: 'Hair wash', quantity: 1, unit_price_amount: 2_000, amount: 2_000 },
      ],
      subtotal_amount: 5_000,
      total_amount: 5_000,
      payments: [{ method: 'Cash', amount: 5_000, reference: null }],
      change_returned: null,
    });
    expect(shaveAndWash.refund_receipt_number).toBe('B3-RF-2026-OCT-00002');
  });

  it('Scenario: A kind 2 return has no lines', async () => {
    const c = await saleC(s.prisma);
    const body = await refundOf({
      sale_id: c.saleId,
      kind: RefundKind.OVERPAYMENT_RETURN,
      payment_method_id: cash,
      reason: 'Duplicate KBZPay transfer of Ma Su',
      external_reference: 'KBZ0001234588',
      amount: 1_000,
    });
    const res = await api.get(AUNG, `/refunds/${body.id}/receipt?format=json`);
    expect(res.body).toMatchObject({ kind: 'refund', lines: [], total_amount: 1_000 });
  });

  it('Scenario: Out of scope — Ko Htet (B1) → 404 not_found', async () => {
    const res = await api.get(HTET, `/refunds/${shaveAndWash.id}/receipt?format=json`);
    expect(res.status).toBe(404);
  });

  it('Scenario: Identical on reprint — the same PDF twice has the same SHA-256', async () => {
    const first = await binary(AUNG, `/refunds/${shaveAndWash.id}/receipt?format=pdf`);
    const again = await binary(AUNG, `/refunds/${shaveAndWash.id}/receipt?format=pdf`);
    expect([first.status, again.status]).toStrictEqual([200, 200]);
    expect(sha(again)).toBe(sha(first));
  });
});

describe('A refund leaves the sale and its receipt alone (task 4.4)', () => {
  it('the sale row and its receipt (json and stored PDF) are byte-identical after a refund', async () => {
    const a = await saleA(s.prisma);
    const path = `/sales/${a.saleId}/receipt`;
    const rowBefore = JSON.stringify(
      await s.prisma.sales.findUniqueOrThrow({ where: { id: a.saleId } }),
      (_key, value: unknown) => (typeof value === 'bigint' ? value.toString() : value),
    );
    // The PDF first: rendering it stores the receipt's attachments, which the JSON then names.
    const pdfBefore = sha(await binary(AUNG, `${path}?format=pdf`));
    const jsonBefore = (await api.get(AUNG, `${path}?format=json`)).body;
    await refundOf({
      sale_id: a.saleId,
      kind: RefundKind.SALE_REFUND,
      payment_method_id: cash,
      reason: REASON,
      items: [{ sale_item_id: a.items[1], amount: 3_000 }],
    });
    const rowAfter = JSON.stringify(
      await s.prisma.sales.findUniqueOrThrow({ where: { id: a.saleId } }),
      (_key, value: unknown) => (typeof value === 'bigint' ? value.toString() : value),
    );
    expect(rowAfter).toBe(rowBefore);
    expect((await api.get(AUNG, `${path}?format=json`)).body).toStrictEqual(jsonBefore);
    expect(sha(await binary(AUNG, `${path}?format=pdf`))).toBe(pdfBefore);
  });
});
