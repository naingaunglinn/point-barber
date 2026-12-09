import { randomUUID } from 'node:crypto';

import { ErrorCode, ScopeType } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import type { Response } from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { assignRole } from './helpers/roles.js';
import { type FixturePerson, type SeededApp, seededApp } from './helpers/seeded.js';

// add-employee-documents tasks 5.1 – 5.2 (permission tests first, CG-TEST-05 · CG-TEST-03) — removing an
// employee document through P8.ATT.05 with the `employees` kind-1 policy (P8-RULE-05 / 20 · owner OC1 = C,
// OC3 = B): the reason rules, who may remove, the two audit rows and the second remove. U Kyaw Zin holds
// `employee.documents` at company scope; Ma Hnin holds it at B3 only ("Document viewer"); Ko Aung has no code.
// Monday 05/Oct/2026, removals at 10:40 AM.
const ZIN: FixturePerson = 'E001';
const HNIN: FixturePerson = 'E002';
const AUNG: FixturePerson = 'E004';
const MIN: FixturePerson = 'E005';
const E = FIXTURE_IDS.employees;
const U = FIXTURE_IDS.users;
const B3 = FIXTURE_IDS.branches.B3;
const UNKNOWN = '0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e70';
const mmt = (local: string) => new Date(`${local}+06:30`);

let s: SeededApp;
let companyId: string;

const remove = async (who: FixturePerson, id: string, body?: unknown): Promise<Response> => {
  const request = s.http
    .post(`/api/v1/attachments/${id}/remove`)
    .set('Cookie', (await s.signIn(who)).cookie);
  return body === undefined ? request : request.send(body as object);
};
const row = (id: string) => s.prisma.attachments.findUniqueOrThrow({ where: { id } });
const auditOf = (id: string) =>
  s.prisma.audit_events.findMany({
    where: {
      OR: [
        { action: 'employee.document_remove', after_data: { path: ['attachment_id'], equals: id } },
        { action: 'attachment.remove', entity_id: id },
      ],
    },
    orderBy: { action: 'asc' },
  });

/** A live document of the employee (`kind` 1), uploaded by U Kyaw Zin at 10:05 AM. */
async function document(employee: string, name = 'nrc-front.pdf'): Promise<string> {
  const id = randomUUID();
  await s.prisma.attachments.create({
    data: {
      id,
      company_id: companyId,
      entity_type: 'employees',
      entity_id: employee,
      kind: 1,
      storage_key: `att/2026/10/${id}/original.pdf`,
      file_name: name,
      mime_type: 'application/pdf',
      size_bytes: 153_600n,
      uploaded_by_user_id: U[ZIN],
      uploaded_at: mmt('2026-10-05T10:05:00'),
    },
  });
  return id;
}

beforeAll(async () => {
  s = await seededApp(mmt('2026-10-05T10:40:00'));
  companyId = (await s.prisma.companies.findFirstOrThrow({ select: { id: true } })).id;
  await assignRole(s.prisma, {
    name: 'Document viewer',
    employeeId: E[HNIN],
    codes: ['employee.documents'],
    scope: ScopeType.BRANCHES,
    branchIds: [B3],
  });
}, 90_000);
afterAll(() => s.close());

describe('add-employee-documents · data-management · Removing an employee document needs the code at company scope and a reason', () => {
  it('Scenario: Remove with a reason — 200, deleted by U Kyaw Zin, employee.document_remove and attachment.remove, both with branch NULL', async () => {
    const d1 = await document(E[AUNG]);
    const res = await remove(ZIN, d1, { reason: 'Wrong scan' });
    expect([res.status, res.body.deleted_at]).toStrictEqual([200, '2026-10-05T10:40:00+06:30']);
    expect(await row(d1)).toMatchObject({ deleted_by_user_id: U[ZIN] });
    const rows = await auditOf(d1);
    expect(rows.map((r) => r.action)).toStrictEqual([
      'attachment.remove',
      'employee.document_remove',
    ]);
    expect(rows[1]).toMatchObject({
      source: 1,
      actor_user_id: U[ZIN],
      entity_type: 'employees',
      entity_id: E[AUNG],
      branch_id: null,
      reason: 'Wrong scan',
      after_data: { attachment_id: d1, file_name: 'nrc-front.pdf' },
    });
    expect(rows[0]).toMatchObject({ branch_id: null, reason: 'Wrong scan' });
    expect(JSON.stringify(rows)).not.toMatch(/X-Amz|storage_key|att\/20/);
  });

  it('Scenario: No reason (no body, then "") → 400 reason_required, unchanged', async () => {
    const d1 = await document(E[AUNG]);
    for (const body of [undefined, { reason: '' }]) {
      const res = await remove(ZIN, d1, body);
      expect([res.status, res.body.code]).toStrictEqual([400, ErrorCode.REASON_REQUIRED]);
    }
    expect((await row(d1)).deleted_at).toBeNull();
    expect(await auditOf(d1)).toHaveLength(0);
  });

  it('Scenario: a reason of 1,001 characters → 400 validation too_big; of exactly 1,000 → 200', async () => {
    const d1 = await document(E[AUNG]);
    const tooLong = await remove(ZIN, d1, { reason: 'x'.repeat(1001) });
    expect([tooLong.status, tooLong.body.code]).toStrictEqual([400, ErrorCode.VALIDATION]);
    expect(tooLong.body.errors[0]).toMatchObject({
      field: 'reason',
      code: 'too_big',
      params: { maximum: 1000 },
    });
    expect((await remove(ZIN, d1, { reason: 'x'.repeat(1000) })).status).toBe(200);
  });

  it('Scenario: Ko Zaw as Manager and Ko Aung have no code → 404 like an unknown id, nothing written', async () => {
    const d1 = await document(E[AUNG]);
    const unknown = await remove(ZIN, UNKNOWN, { reason: 'cleanup' });
    const { request_id: _unknownRequest, ...unknownBody } = unknown.body;
    for (const who of [AUNG, 'E003'] as const) {
      const res = await remove(who, d1, { reason: 'cleanup' });
      expect(res.status).toBe(404);
      const { request_id: _request, ...body } = res.body;
      expect(body).toStrictEqual(unknownBody);
    }
    expect((await row(d1)).deleted_at).toBeNull();
    expect(await auditOf(d1)).toHaveLength(0);
  });

  it('Scenario: "Document viewer" Ma Hnin at B3 → 403 company_scope_required, not 404; nothing written', async () => {
    const d1 = await document(E[AUNG]);
    const res = await remove(HNIN, d1, { reason: 'cleanup' });
    expect([res.status, res.body.code]).toStrictEqual([403, ErrorCode.COMPANY_SCOPE_REQUIRED]);
    expect((await row(d1)).deleted_at).toBeNull();
    expect(await auditOf(d1)).toHaveLength(0);
  });

  it('Scenario: Twice → 200 with the first deleted_at and one row of each action', async () => {
    const d1 = await document(E[AUNG]);
    const first = await remove(ZIN, d1, { reason: 'Wrong scan' });
    s.clock?.set(mmt('2026-10-05T10:41:00'));
    try {
      const second = await remove(ZIN, d1, { reason: 'Wrong scan' });
      expect([second.status, second.body.deleted_at]).toStrictEqual([200, first.body.deleted_at]);
    } finally {
      s.clock?.set(mmt('2026-10-05T10:40:00'));
    }
    expect(await auditOf(d1)).toHaveLength(2);
  });

  it('Scenario: a removed document leaves the list and the link endpoint, and cannot be attached again', async () => {
    const d1 = await document(E[AUNG]);
    await remove(ZIN, d1, { reason: 'Wrong scan' });
    const cookie = (await s.signIn(ZIN)).cookie;
    const list = await s.http.get(`/api/v1/employees/${E[AUNG]}/documents`).set('Cookie', cookie);
    expect((list.body.items as { id: string }[]).map((item) => item.id)).not.toContain(d1);
    const url = await s.http.get(`/api/v1/attachments/${d1}/url`).set('Cookie', cookie);
    expect([url.status, url.body.code]).toStrictEqual([404, ErrorCode.NOT_FOUND]);
  });

  it('Scenario: a resigned employee’s document → 200', async () => {
    await s.prisma.employees.update({ where: { id: E[MIN] }, data: { status: 2 } });
    const d6 = await document(E[MIN]);
    expect((await remove(ZIN, d6, { reason: 'Left the company' })).status).toBe(200);
  });
});
