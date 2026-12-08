import { ErrorCode, ScopeType, attachmentSchema } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import type { Response } from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { Audit } from '../src/modules/platform/index.js';
import { assignRole } from './helpers/roles.js';
import { type FixturePerson, type SeededApp, seededApp } from './helpers/seeded.js';

// add-employee-documents tasks 3.1 – 3.7 (permission tests first, CG-TEST-05 · CG-TEST-03) — the `employees`
// kind-1 policy, `GET /v1/employees/{id}/documents` (P8.DOC.01) and the view audit of P8.ATT.04 (P8-RULE-05 /
// 20 · API-PERM-03 / 07 · owner OC1 = C, OC2 = A, OC4 = A). Who holds `employee.documents`: U Kyaw Zin
// (Admin, company scope). Who does not: Ma Hnin (Manager, B3), Ko Aung (his own record), and "Document viewer"
// Ma Hnin at B3 — a branch-scope grant of a private code reaches nothing. "Document viewer" Ko Min at company
// scope is a holder. Monday 05/Oct/2026 10:30.
const ZIN: FixturePerson = 'E001';
const HNIN: FixturePerson = 'E002';
const AUNG: FixturePerson = 'E004';
const MIN: FixturePerson = 'E005';
const NAING: FixturePerson = 'E009';
const E = FIXTURE_IDS.employees;
const B3 = FIXTURE_IDS.branches.B3;
const UNKNOWN = '0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e70';
const ID = (n: number) => `0199a3f2-0000-7000-8a00-${String(n).padStart(12, '0')}`;
const D1 = ID(101); // Ko Aung's nrc-front.pdf, 10:05
const D2 = ID(102); // Ko Aung's contract-aung.pdf, 10:20
const D3 = ID(103); // the same minute as D2: the tie is broken by id, descending
const PHOTO = ID(104); // Ko Aung's photo, kind 2
const GONE = ID(105); // a removed document of Ko Aung
const OTHER = ID(106); // Ko Min's document
const OLD = ID(107); // Ko Naing's document of 05/Sep/2026

let s: SeededApp;
let companyId: string;

async function as(who: FixturePerson, path: string): Promise<Response> {
  return s.http.get(`/api/v1${path}`).set('Cookie', (await s.signIn(who)).cookie);
}
const documents = (who: FixturePerson, employee: string) =>
  as(who, `/employees/${employee}/documents`);
const idsOf = (res: Response) => (res.body.items as { id: string }[]).map((item) => item.id);
const viewRows = () =>
  s.prisma.audit_events.findMany({ where: { action: 'employee.document_view' } });

const insertRow = (
  id: string,
  employeeId: string,
  kind: number,
  uploadedAt: string,
  extra: { deleted?: boolean; name?: string } = {},
) =>
  s.prisma.attachments.create({
    data: {
      id,
      company_id: companyId,
      entity_type: 'employees',
      entity_id: employeeId,
      kind,
      storage_key: `att/2026/10/${id}/original.${kind === 1 ? 'pdf' : 'jpg'}`,
      file_name: extra.name ?? (kind === 1 ? 'nrc-front.pdf' : 'photo-aung.jpg'),
      mime_type: kind === 1 ? 'application/pdf' : 'image/jpeg',
      size_bytes: 153_600n,
      uploaded_by_user_id: FIXTURE_IDS.users[ZIN],
      uploaded_at: new Date(uploadedAt),
      image_width: kind === 1 ? null : 600,
      image_height: kind === 1 ? null : 600,
      ...(extra.deleted === true
        ? {
            deleted_at: new Date('2026-10-05T10:25:00+06:30'),
            deleted_by_user_id: FIXTURE_IDS.users[ZIN],
          }
        : {}),
    },
  });

beforeAll(async () => {
  s = await seededApp(new Date('2026-10-05T10:30:00+06:30'));
  companyId = (await s.prisma.companies.findFirstOrThrow({ select: { id: true } })).id;
  await insertRow(D1, E[AUNG], 1, '2026-10-05T10:05:00+06:30');
  await insertRow(D2, E[AUNG], 1, '2026-10-05T10:20:00+06:30', { name: 'contract-aung.pdf' });
  await insertRow(D3, E[AUNG], 1, '2026-10-05T10:20:00+06:30', { name: 'id-back.pdf' });
  await insertRow(PHOTO, E[AUNG], 2, '2026-10-05T10:21:00+06:30');
  await insertRow(GONE, E[AUNG], 1, '2026-10-05T10:22:00+06:30', { deleted: true });
  await insertRow(OTHER, E[MIN], 1, '2026-10-05T10:23:00+06:30');
  await insertRow(OLD, E[NAING], 1, '2026-09-05T09:00:00+06:30');
  // "Document viewer": `employee.documents` only. Ma Hnin at B3 (reaches nothing), Ko Min at company scope.
  await assignRole(s.prisma, {
    name: 'Document viewer',
    employeeId: E[HNIN],
    codes: ['employee.documents'],
    scope: ScopeType.BRANCHES,
    branchIds: [B3],
  });
  await assignRole(s.prisma, {
    name: 'Document viewer',
    employeeId: E[MIN],
    codes: ['employee.documents'],
    scope: ScopeType.COMPANY,
  });
}, 90_000);
afterAll(() => s.close());

describe('add-employee-documents · organization · Only a company-scope holder of employee.documents lists', () => {
  it('Scenario: U Kyaw Zin (company scope) lists Ko Aung → 200', async () => {
    const res = await documents(ZIN, E[AUNG]);
    expect(res.status).toBe(200);
  });

  it('Scenario: Ko Min with "Document viewer" at company scope lists → 200', async () => {
    expect((await documents(MIN, E[AUNG])).status).toBe(200);
  });

  it('Scenario: Ko Aung, who has no code, is refused on his own record → 403 forbidden', async () => {
    const res = await documents(AUNG, E[AUNG]);
    expect([res.status, res.body.code]).toStrictEqual([403, ErrorCode.FORBIDDEN]);
    expect(res.body.context).toMatchObject({ required: 'employee.documents' });
  });

  it('Scenario: Ko Zaw as Manager of B1 has no code → 403 forbidden', async () => {
    // Ma Hnin also holds the test role below; Ko Zaw (Manager of B1) holds the seed Manager role only.
    const res = await documents('E003', E[AUNG]);
    expect([res.status, res.body.code]).toStrictEqual([403, ErrorCode.FORBIDDEN]);
  });

  it('Scenario: "Document viewer" Ma Hnin at B3 → 403 company_scope_required, also for an employee with no documents', async () => {
    for (const employee of [E[AUNG], E.E003]) {
      const res = await documents(HNIN, employee);
      expect([res.status, res.body.code]).toStrictEqual([403, ErrorCode.COMPANY_SCOPE_REQUIRED]);
    }
  });

  it('Scenario: no session → 401', async () => {
    const res = await s.http.get(`/api/v1/employees/${E[AUNG]}/documents`);
    expect(res.status).toBe(401);
  });

  it('Scenario: the guard answers before the lookup — a non-holder gets 403 for an unknown id, the holder 404', async () => {
    const refused = await documents(AUNG, UNKNOWN);
    expect([refused.status, refused.body.code]).toStrictEqual([403, ErrorCode.FORBIDDEN]);
    const missing = await documents(ZIN, UNKNOWN);
    expect([missing.status, missing.body.code]).toStrictEqual([404, ErrorCode.NOT_FOUND]);
    const notUuid = await documents(ZIN, 'not-a-uuid');
    expect([notUuid.status, notUuid.body.code]).toStrictEqual([404, ErrorCode.NOT_FOUND]);
  });
});

describe('add-employee-documents · organization · The list returns the live documents, newest first', () => {
  it('Scenario: the photo, the removed row and another employee’s rows are left out; newest first, tie by id', async () => {
    const res = await documents(ZIN, E[AUNG]);
    expect(idsOf(res)).toStrictEqual([D3, D2, D1]);
    for (const item of res.body.items) {
      const parsed = attachmentSchema.parse(item);
      expect(parsed).toMatchObject({ entity_type: 'employees', kind: 1, staging: false });
    }
    expect(res.body.items[2]).toMatchObject({
      file_name: 'nrc-front.pdf',
      mime_type: 'application/pdf',
      size_bytes: 153_600,
      image: null,
      uploaded_at: '2026-10-05T10:05:00+06:30',
      uploaded_by: { user_id: FIXTURE_IDS.users[ZIN] },
    });
    expect(JSON.stringify(res.body)).not.toMatch(/https?:|att\/20|storage_key|X-Amz/);
  });

  it('Scenario: an employee with no document → 200 with an empty list', async () => {
    const res = await documents(ZIN, E.E003);
    expect([res.status, res.body]).toStrictEqual([200, { items: [] }]);
  });

  it('Scenario: any status — a former employee’s document is still listed', async () => {
    await s.prisma.employees.update({ where: { id: E[NAING] }, data: { status: 2 } });
    const res = await documents(ZIN, E[NAING]);
    expect([res.status, idsOf(res)]).toStrictEqual([200, [OLD]]);
  });

  it('Scenario: listing writes no audit row and asks for no link', async () => {
    const before = await s.prisma.audit_events.count({
      where: { action: { startsWith: 'employee.document' } },
    });
    await documents(ZIN, E[AUNG]);
    const after = await s.prisma.audit_events.count({
      where: { action: { startsWith: 'employee.document' } },
    });
    expect(after).toBe(before);
  });
});

describe('add-employee-documents · data-management · The employees kind-1 policy hides the rows from everyone but a company-scope holder', () => {
  const list = (who: FixturePerson) =>
    as(who, `/attachments?entity_type=employees&entity_id=${E[AUNG]}`);

  it('Scenario: the admin lists the photo and the documents of Ko Aung (200)', async () => {
    const res = await list(ZIN);
    expect(res.status).toBe(200);
    expect(idsOf(res)).toStrictEqual([PHOTO, D3, D2, D1]);
  });

  it('Scenario: Ko Aung, Ma Hnin and "Document viewer" Ma Hnin at B3 list the photo only — 200, no 403', async () => {
    for (const who of [AUNG, 'E003', HNIN] as const) {
      const res = await list(who);
      expect([res.status, idsOf(res)]).toStrictEqual([200, [PHOTO]]);
    }
  });

  it('Scenario: a single read of a hidden document is 404 with the body of an unknown id, by id and by URL', async () => {
    const unknown = await as(AUNG, `/attachments/${UNKNOWN}`);
    const { request_id: _unknownRequest, ...unknownBody } = unknown.body;
    for (const who of [AUNG, HNIN] as const) {
      for (const path of [`/attachments/${D1}`, `/attachments/${D1}/url`]) {
        const res = await as(who, path);
        expect(res.status).toBe(404);
        const { request_id: _request, ...body } = res.body;
        expect(body).toStrictEqual(unknownBody);
        expect(JSON.stringify(res.body)).not.toContain(D1);
      }
    }
  });

  it('Scenario: the holder reads a document by id (200) and a removed one is 404', async () => {
    expect((await as(ZIN, `/attachments/${D1}`)).status).toBe(200);
    expect((await as(MIN, `/attachments/${D1}`)).status).toBe(200);
    expect((await as(ZIN, `/attachments/${GONE}`)).status).toBe(404);
  });
});

describe('add-employee-documents · data-management · Every signed link of an employee document leaves one employee.document_view row', () => {
  it('Scenario: one link, one row — entity employees, branch NULL, after_data with the file name, variant and download', async () => {
    const before = (await viewRows()).length;
    const res = await as(ZIN, `/attachments/${D1}/url`);
    expect(res.status).toBe(200);
    expect(typeof res.body.url).toBe('string');
    const rows = await viewRows();
    expect(rows).toHaveLength(before + 1);
    expect(rows.at(-1)).toMatchObject({
      source: 1,
      entity_type: 'employees',
      entity_id: E[AUNG],
      branch_id: null,
      actor_user_id: FIXTURE_IDS.users[ZIN],
      after_data: {
        attachment_id: D1,
        file_name: 'nrc-front.pdf',
        variant: 'original',
        download: false,
      },
    });
    expect(JSON.stringify(rows.at(-1))).not.toMatch(/X-Amz|att\/20|storage_key/);
  });

  it('Scenario: a second link, with download, is a second row — every link is audited', async () => {
    const before = (await viewRows()).length;
    await as(ZIN, `/attachments/${D1}/url?download=true`);
    await as(ZIN, `/attachments/${D1}/url?variant=w400`);
    const rows = await viewRows();
    expect(rows).toHaveLength(before + 2);
    expect(rows.at(-2)?.after_data).toMatchObject({ variant: 'original', download: true });
    expect(rows.at(-1)?.after_data).toMatchObject({ variant: 'w400', download: false });
  });

  it('Scenario: a refused caller and a removed row write none', async () => {
    const before = (await viewRows()).length;
    expect((await as(AUNG, `/attachments/${D1}/url`)).status).toBe(404);
    expect((await as(HNIN, `/attachments/${D1}/url`)).status).toBe(404);
    expect((await as(ZIN, `/attachments/${GONE}/url`)).status).toBe(404);
    expect(await viewRows()).toHaveLength(before);
  });

  it('Scenario: a photo link, a list and a metadata read write none', async () => {
    const before = (await viewRows()).length;
    expect((await as(AUNG, `/attachments/${PHOTO}/url`)).status).toBe(200);
    await as(ZIN, `/attachments/${D1}`);
    await as(ZIN, `/attachments?entity_type=employees&entity_id=${E[AUNG]}`);
    await documents(ZIN, E[AUNG]);
    expect(await viewRows()).toHaveLength(before);
  });

  it('Scenario: the audit failure stops the link — 500, no url in the body, no row', async () => {
    // The row is emitted inside the request transaction and the link is returned after the commit, so a
    // writer that fails leaves no link (fail closed, design D5).
    const before = (await viewRows()).length;
    const emit = vi.spyOn(s.app.get(Audit), 'emit').mockRejectedValue(new Error('audit is down'));
    try {
      const res = await as(ZIN, `/attachments/${D1}/url`);
      expect(res.status).toBe(500);
      expect(JSON.stringify(res.body)).not.toMatch(/"url"|X-Amz/);
    } finally {
      emit.mockRestore();
    }
    expect(await viewRows()).toHaveLength(before);
  });
});
