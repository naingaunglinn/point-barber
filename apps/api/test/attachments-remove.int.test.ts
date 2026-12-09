import { randomUUID } from 'node:crypto';

import { ErrorCode, moneyFromWire } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import type { Response } from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { TransactionRunner } from '../src/common/database/transaction-runner.js';
import { ProblemException } from '../src/common/http/problem.exception.js';
import { RequestContext } from '../src/common/http/request-context.js';
import {
  AttachmentPolicies,
  type AttachmentPolicy,
  Attachments,
} from '../src/modules/platform/index.js';
import { finishedSale } from './builders/sales.js';
import { type FixturePerson, type SeededApp, seededApp } from './helpers/seeded.js';

// add-attachments-upload tasks 4.5 / 4.6 / 4.8 — POST /v1/attachments/{id}/remove (P8.ATT.05 · P8-RULE-03 ·
// API-ERR-02 · API-IDEM-06 · CG-SEC-10 · CG-TEST-05): 404, 403, 400, 409 in that order, a soft delete with
// its audit row, and the deny matrix. Monday 05/Oct/2026 10:30 AM. Ko Aung (Barber · B3), Ko Min (Barber · B3),
// Ko Thura (Barber · B2), U Kyaw Zin (Admin · company), Ma Hnin (Manager · B3).
const { users, branches } = FIXTURE_IDS;
const AUNG: FixturePerson = 'E004';
const MIN: FixturePerson = 'E005';
const THURA: FixturePerson = 'E007';
const ZIN: FixturePerson = 'E001';
const HNIN: FixturePerson = 'E002';
const UNKNOWN = '0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e70';
const NOW = new Date('2026-10-05T10:30:00+06:30');

let s: SeededApp;
let companyId: string;

async function post(who: FixturePerson, id: string, body?: object): Promise<Response> {
  const request = s.http
    .post(`/api/v1/attachments/${id}/remove`)
    .set('Cookie', (await s.signIn(who)).cookie);
  return body === undefined ? request : request.send(body);
}
const auditRows = (id?: string) =>
  s.prisma.audit_events.findMany({
    where: { action: 'attachment.remove', ...(id === undefined ? {} : { entity_id: id }) },
  });
const row = (id: string) => s.prisma.attachments.findUniqueOrThrow({ where: { id } });

async function insert(
  entityType: string,
  entityId: string,
  over: { by?: string; kind?: number; deleted?: boolean } = {},
): Promise<string> {
  const id = randomUUID();
  await s.prisma.attachments.create({
    data: {
      id,
      company_id: companyId,
      entity_type: entityType,
      entity_id: entityId,
      kind: over.kind ?? 1,
      storage_key: `att/2026/10/${id}/original.pdf`,
      file_name: 'nrc-front.pdf',
      mime_type: 'application/pdf',
      size_bytes: 1_000n,
      uploaded_by_user_id: over.by ?? users[AUNG],
      uploaded_at: new Date('2026-10-05T10:05:00+06:30'),
      ...(over.deleted === true
        ? { deleted_at: new Date('2026-10-05T10:15:00+06:30'), deleted_by_user_id: users[AUNG] }
        : {}),
    },
  });
  return id;
}
const staging = (who: FixturePerson = AUNG, over: { deleted?: boolean } = {}) =>
  insert('uploads', users[who], { by: users[who], ...over });

beforeAll(async () => {
  s = await seededApp(NOW);
  companyId = (await s.prisma.companies.findFirstOrThrow({ select: { id: true } })).id;
}, 90_000);
afterAll(() => s.close());
afterEach(() => vi.restoreAllMocks());

describe('add-attachments-upload · data-management · Remove is a soft delete', () => {
  it('Scenario: Removing your own staging file — 200, deleted_at, deleted_by, one audit row with no reason', async () => {
    const a = await staging();
    const res = await post(AUNG, a);
    expect(res.status).toBe(200);
    expect(res.body.deleted_at).toBe('2026-10-05T10:30:00+06:30');
    expect(await row(a)).toMatchObject({ deleted_by_user_id: users[AUNG] });
    const [audit, ...rest] = await auditRows(a);
    expect(rest).toStrictEqual([]);
    expect(audit).toMatchObject({
      source: 1,
      reason: null,
      entity_type: 'attachments',
      branch_id: null,
    });
    expect(JSON.stringify(audit)).not.toMatch(/storage_key|X-Amz|att\/20/);
  });

  it('Scenario: Removing twice — 200, deleted_at unchanged, no second audit row', async () => {
    const a = await staging();
    await post(AUNG, a);
    s.clock?.set(new Date('2026-10-05T10:31:00+06:30'));
    const again = await post(AUNG, a);
    s.clock?.set(NOW);
    expect([again.status, again.body.deleted_at]).toStrictEqual([200, '2026-10-05T10:30:00+06:30']);
    expect(await auditRows(a)).toHaveLength(1);
  });

  it('Scenario: Someone else’s staging file is 404, with the body of an unknown id, and stays as it was', async () => {
    const a = await staging();
    const unknown = await post(MIN, UNKNOWN);
    const res = await post(MIN, a);
    expect([res.status, res.body.code]).toStrictEqual([404, ErrorCode.NOT_FOUND]);
    const { request_id: _a, ...unknownBody } = unknown.body;
    const { request_id: _b, ...body } = res.body;
    expect(body).toStrictEqual(unknownBody);
    expect((await row(a)).deleted_at).toBeNull();
  });

  it('Scenario: A removed row of another user is 404, not 200', async () => {
    const a = await staging(AUNG, { deleted: true });
    expect((await post(MIN, a)).status).toBe(404);
  });

  it('Scenario: The current logo — 400 reason_required without a reason, then 409 attachment_in_use with the field', async () => {
    const logo = await insert('companies', companyId, { kind: 2 });
    const first = await post(AUNG, logo);
    expect([first.status, first.body.code]).toStrictEqual([400, ErrorCode.REASON_REQUIRED]);
    const second = await post(AUNG, logo, { reason: 'wrong picture' });
    expect([second.status, second.body.code, second.body.context]).toStrictEqual([
      409,
      ErrorCode.ATTACHMENT_IN_USE,
      { field: 'logo_attachment_id' },
    ]);
    expect((await row(logo)).deleted_at).toBeNull();
    expect(await auditRows(logo)).toStrictEqual([]);
  });

  it('Scenario: A reason of 1,001 characters is 400 validation on reason', async () => {
    const a = await staging();
    const res = await post(AUNG, a, { reason: 'x'.repeat(1001) });
    expect(res.status).toBe(400);
    expect(res.body.errors[0]).toMatchObject({
      field: 'reason',
      code: 'too_big',
      params: { maximum: 1000 },
    });
  });

  it('Scenario: A link and a removal at the same moment — the row lock orders them; a linked row is never deleted as staging', async () => {
    const a = await staging();
    const linking = RequestContext.run({ request_id: 'req-race', user_id: users[AUNG] }, () =>
      s.app
        .get(TransactionRunner)
        .run((tx) =>
          s.app
            .get(Attachments)
            .link(tx, [a], { entity_type: 'expenses', entity_id: randomUUID(), kinds: [1] }),
        )
        .then(
          () => 'linked',
          () => 'not_found',
        ),
    );
    const [linked, removed] = await Promise.all([linking, post(AUNG, a)]);
    if (linked === 'linked') {
      // Link first: the removal found a linked row (no policy for it here), so it was refused and deleted nothing.
      expect(removed.status).not.toBe(200);
      expect((await row(a)).deleted_at).toBeNull();
    } else {
      // Removal first: 200, and the link then found a deleted row.
      expect(removed.status).toBe(200);
      expect((await row(a)).deleted_at).not.toBeNull();
    }
  });
});

describe('add-attachments-upload · data-management · System files are read by their owner’s rule and never removed here', () => {
  it('Scenario: A receipt is a system file — 403 for U Kyaw Zin (reads B3), 404 for Ko Thura (B2)', async () => {
    const { saleId } = await finishedSale(s.prisma, {
      branch: branches.B3,
      receipt: 'B3-2026-OCT-00001',
      total: moneyFromWire(10_000),
      finishedAt: new Date('2026-10-05T10:00:00+06:30'),
    });
    const receipt = await insert('sales', saleId);
    const zin = await post(ZIN, receipt, { reason: 'cleanup' });
    expect([zin.status, zin.body.code]).toStrictEqual([403, ErrorCode.FORBIDDEN]);
    const thura = await post(THURA, receipt, { reason: 'cleanup' });
    expect([thura.status, thura.body.code]).toStrictEqual([404, ErrorCode.NOT_FOUND]);
    expect((await row(receipt)).deleted_at).toBeNull();
  });

  it('Scenario: Another user’s export looks missing — 404 for U Kyaw Zin, 403 for its requester Ma Hnin', async () => {
    const exportId = randomUUID();
    await s.prisma.exports.create({
      data: {
        id: exportId,
        requested_by_user_id: users[HNIN],
        kind: 1,
        format: 1,
        query: {},
        language: 1,
        requested_at: NOW,
        business_date: new Date('2026-10-05T00:00:00Z'),
      },
    });
    const file = await insert('exports', exportId);
    expect((await post(ZIN, file, { reason: 'cleanup' })).status).toBe(404);
    expect((await post(HNIN, file, { reason: 'cleanup' })).status).toBe(403);
    expect((await row(file)).deleted_at).toBeNull();
  });
});

describe('add-attachments-upload · data-management · A policy decides who removes', () => {
  const expenses = (over: Partial<AttachmentPolicy>): AttachmentPolicy => ({
    entity_type: 'expenses',
    kind: 1,
    read: () => 'allow',
    remove: () => 'allow',
    ...over,
  });
  const useExpenses = (policy: AttachmentPolicy) => {
    const policies = s.app.get(AttachmentPolicies);
    const real = policies.of.bind(policies);
    vi.spyOn(policies, 'of').mockImplementation((type, kind) =>
      type === 'expenses' && kind === 1 ? policy : real(type, kind),
    );
  };

  it('Scenario: A reader without the remove right — 403, nothing changes, no audit row', async () => {
    useExpenses(expenses({ remove: () => 'deny' }));
    const x = await insert('expenses', randomUUID());
    const res = await post(AUNG, x, { reason: 'cleanup' });
    expect([res.status, res.body.code]).toStrictEqual([403, ErrorCode.FORBIDDEN]);
    expect((await row(x)).deleted_at).toBeNull();
    expect(await auditRows(x)).toStrictEqual([]);
  });

  it('Scenario: A removal that is not a staging file leaves an audit row with its reason', async () => {
    useExpenses(expenses({}));
    const x = await insert('expenses', randomUUID());
    const res = await post(MIN, x, { reason: 'duplicate' });
    expect(res.status).toBe(200);
    expect(await row(x)).toMatchObject({ deleted_by_user_id: users[MIN] });
    expect(await auditRows(x)).toMatchObject([{ reason: 'duplicate' }]);
  });

  it('Scenario: No reason on a file that is not your own staging file — 400 reason_required', async () => {
    useExpenses(expenses({}));
    const x = await insert('expenses', randomUUID());
    expect((await post(MIN, x)).body.code).toBe(ErrorCode.REASON_REQUIRED);
  });

  it('Scenario: The policy’s own refusal answers before the 404 — a thrown 403 company_scope_required', async () => {
    useExpenses(
      expenses({
        read: () => 'hidden',
        remove: () => {
          throw new ProblemException(ErrorCode.COMPANY_SCOPE_REQUIRED, 403);
        },
      }),
    );
    const x = await insert('expenses', randomUUID());
    const res = await post(MIN, x, { reason: 'x' });
    expect([res.status, res.body.code]).toStrictEqual([403, ErrorCode.COMPANY_SCOPE_REQUIRED]);
  });

  it('Scenario: The policy’s audit.remove entry is written beside attachment.remove, in the same request', async () => {
    const entity = randomUUID();
    useExpenses(
      expenses({
        audit: {
          remove: (_caller, found, reason) => ({
            action: 'employee.document_remove',
            entity_type: 'employees',
            entity_id: found.entity_id,
            after: { attachment_id: found.id, file_name: found.file_name },
            reason,
          }),
        },
      }),
    );
    const x = await insert('expenses', entity);
    expect((await post(ZIN, x, { reason: 'Wrong scan' })).status).toBe(200);
    const rows = await s.prisma.audit_events.findMany({
      where: {
        action: { in: ['attachment.remove', 'employee.document_remove'] },
        request_id: { not: null },
      },
      orderBy: { occurred_at: 'asc' },
    });
    const mine = rows.filter((found) => found.entity_id === x || found.entity_id === entity);
    expect(mine.map((found) => found.action).sort()).toStrictEqual([
      'attachment.remove',
      'employee.document_remove',
    ]);
    expect(new Set(mine.map((found) => found.request_id)).size).toBe(1);
  });
});
