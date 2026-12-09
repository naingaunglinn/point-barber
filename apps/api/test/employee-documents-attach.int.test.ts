import { randomUUID } from 'node:crypto';

import { ErrorCode, ScopeType } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import type { Response } from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { Audit } from '../src/modules/platform/index.js';
import { assignRole } from './helpers/roles.js';
import { type FixturePerson, type SeededApp, seededApp } from './helpers/seeded.js';

// add-employee-documents tasks 4.1 – 4.5 — `POST /v1/employees/{id}/documents` (P8.DOC.02 · P8-RULE-03 /
// 05 / 20 · API-LIM-03 · API-IDEM-06 · CG-TEST-03): the checks in their order, the refusals of `link`, the limit
// of 20 and its race, and the `employee.document_add` audit row. Staging rows are written directly (the upload
// endpoint has its own tests). Monday 05/Oct/2026; files uploaded at 10:05 AM, attached from 10:20 AM.
const ZIN: FixturePerson = 'E001';
const HNIN: FixturePerson = 'E002';
const AUNG: FixturePerson = 'E004';
const MIN: FixturePerson = 'E005';
const E = FIXTURE_IDS.employees;
const B3 = FIXTURE_IDS.branches.B3;
const U = FIXTURE_IDS.users;
const UNKNOWN = '0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e70';
const mmt = (local: string) => new Date(`${local}+06:30`);
const NOW = mmt('2026-10-05T10:20:00');

let s: SeededApp;
let companyId: string;

const post = async (who: FixturePerson, employee: string, body: unknown): Promise<Response> =>
  s.http
    .post(`/api/v1/employees/${employee}/documents`)
    .set('Cookie', (await s.signIn(who)).cookie)
    .send(body as object);
const attach = (who: FixturePerson, employee: string, ids: string[]) =>
  post(who, employee, { attachment_ids: ids });
const idsOf = (res: Response) => (res.body.items as { id: string }[]).map((item) => item.id);
const row = (id: string) => s.prisma.attachments.findUniqueOrThrow({ where: { id } });
const addRows = () =>
  s.prisma.audit_events.findMany({
    where: { action: 'employee.document_add' },
    orderBy: { id: 'asc' },
  });

/** The `employee.document_add` rows of these files, in the order of `ids`. */
async function addRowsOf(ids: string[]) {
  const rows = await addRows();
  return ids.flatMap((id) =>
    rows.filter((r) => (r.after_data as { attachment_id?: string } | null)?.attachment_id === id),
  );
}

type Spec = {
  by?: string;
  at?: string;
  kind?: number;
  name?: string;
  entity?: { type: string; id: string };
  deleted?: boolean;
};

/** A staging row of `by` (U Kyaw Zin when absent); a live row of an entity when `entity` is given. */
async function file(spec: Spec = {}): Promise<string> {
  const id = randomUUID();
  const by = spec.by ?? U[ZIN];
  const kind = spec.kind ?? 1;
  await s.prisma.attachments.create({
    data: {
      id,
      company_id: companyId,
      entity_type: spec.entity?.type ?? 'uploads',
      entity_id: spec.entity?.id ?? by,
      kind,
      storage_key: `att/2026/10/${id}/original.${kind === 3 ? 'csv' : 'pdf'}`,
      file_name: spec.name ?? 'nrc-front.pdf',
      mime_type: kind === 3 ? 'text/csv' : 'application/pdf',
      size_bytes: 153_600n,
      uploaded_by_user_id: by,
      uploaded_at: mmt(spec.at ?? '2026-10-05T10:05:00'),
      ...(spec.deleted === true ? { deleted_at: NOW, deleted_by_user_id: by } : {}),
    },
  });
  return id;
}
/** `count` live documents of the employee, each a minute apart. */
async function documentsOf(employee: string, count: number): Promise<string[]> {
  const made: string[] = [];
  for (let i = 0; i < count; i += 1) {
    made.push(
      await file({
        entity: { type: 'employees', id: employee },
        name: `doc-${String(i + 1).padStart(2, '0')}.pdf`,
      }),
    );
  }
  return made;
}
/** Soft-deletes the employee's live documents, so the tests that count start from none (CG-TEST-09). */
const clear = (employee: string) =>
  s.prisma.attachments.updateMany({
    where: { entity_type: 'employees', entity_id: employee, deleted_at: null },
    data: { deleted_at: NOW, deleted_by_user_id: U[ZIN] },
  });
const liveCount = (employee: string) =>
  s.prisma.attachments.count({
    where: { entity_type: 'employees', entity_id: employee, kind: 1, deleted_at: null },
  });
const invalid = (res: Response, attachmentId: string, reason: string) => {
  expect([res.status, res.body.code]).toStrictEqual([422, ErrorCode.ATTACHMENT_INVALID]);
  expect(res.body.context).toStrictEqual({ attachment_id: attachmentId, reason });
};

beforeAll(async () => {
  s = await seededApp(NOW);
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

describe('add-employee-documents · organization · Attaching documents links the caller’s own fresh staging files', () => {
  it('Scenario: One file — 200 with the list; the row is the employee’s, no longer staging', async () => {
    const d1 = await file();
    const res = await attach(ZIN, E[AUNG], [d1]);
    expect([res.status, idsOf(res)]).toStrictEqual([200, [d1]]);
    expect(await row(d1)).toMatchObject({
      entity_type: 'employees',
      entity_id: E[AUNG],
      deleted_at: null,
    });
    expect(res.body.items[0]).toMatchObject({ staging: false, expires_at: null, kind: 1 });
  });

  it('Scenario: A PDF and a photo together — both kind 1, the later upload first', async () => {
    const d1 = await file({ at: '2026-10-05T10:05:00' });
    const d3 = await file({ at: '2026-10-05T10:06:00', name: 'receipt-bill.jpg' });
    const res = await attach(ZIN, E[MIN], [d1, d3]);
    expect([res.status, idsOf(res)]).toStrictEqual([200, [d3, d1]]);
  });

  it('Scenario: The answer is the whole list — a second attach answers both', async () => {
    const employee = E.E003;
    const d1 = await file({ at: '2026-10-05T10:05:00' });
    const d2 = await file({ at: '2026-10-05T10:07:00' });
    await attach(ZIN, employee, [d1]);
    const res = await attach(ZIN, employee, [d2]);
    expect([res.status, idsOf(res)]).toStrictEqual([200, [d2, d1]]);
  });

  it('Scenario: An image upload (kind 2) and an import file (kind 3) are not documents → type_not_allowed, still staging', async () => {
    const image = await file({ kind: 2, name: 'logo-a.png' });
    const csv = await file({ kind: 3, name: 'customers.csv' });
    invalid(await attach(ZIN, E[AUNG], [image]), image, 'type_not_allowed');
    invalid(await attach(ZIN, E[AUNG], [csv]), csv, 'type_not_allowed');
    expect((await row(image)).entity_type).toBe('uploads');
    expect((await row(csv)).entity_type).toBe('uploads');
  });

  it('Scenario: Someone else’s staging file → not_yours, and it stays Ko Min’s', async () => {
    const d7 = await file({ by: U[MIN] });
    invalid(await attach(ZIN, E[AUNG], [d7]), d7, 'not_yours');
    expect(await row(d7)).toMatchObject({ entity_type: 'uploads', entity_id: U[MIN] });
  });

  it('Scenario: 24 hours to the second — 10:04:59 passes, 10:05:00 → expired', async () => {
    try {
      const first = await file({ at: '2026-10-05T10:05:00' });
      const second = await file({ at: '2026-10-05T10:05:00' });
      s.clock?.set(mmt('2026-10-06T10:04:59'));
      expect((await attach(ZIN, E[AUNG], [first])).status).toBe(200);
      s.clock?.set(mmt('2026-10-06T10:05:00'));
      invalid(await attach(ZIN, E[AUNG], [second]), second, 'expired');
    } finally {
      s.clock?.set(NOW);
    }
  });

  it('Scenario: A file already used → already_linked, and it stays where it was', async () => {
    const d1 = await file();
    await attach(ZIN, E[AUNG], [d1]);
    invalid(await attach(ZIN, E.E002, [d1]), d1, 'already_linked');
    expect((await row(d1)).entity_id).toBe(E[AUNG]);
  });

  it('Scenario: A missing or removed file → not_found', async () => {
    invalid(await attach(ZIN, E[AUNG], [UNKNOWN]), UNKNOWN, 'not_found');
    const gone = await file({ deleted: true });
    invalid(await attach(ZIN, E[AUNG], [gone]), gone, 'not_found');
  });

  it('Scenario: One bad id links nothing — the good file stays staging, the first failing id is named', async () => {
    const d1 = await file();
    const res = await attach(ZIN, E[AUNG], [d1, UNKNOWN]);
    invalid(res, UNKNOWN, 'not_found');
    expect((await row(d1)).entity_type).toBe('uploads');
  });

  it('Scenario: A repeated id counts once; the same request again is 200 with the same list', async () => {
    const d1 = await file();
    const first = await attach(ZIN, E.E002, [d1, d1]);
    expect([first.status, idsOf(first)]).toStrictEqual([200, [d1]]);
    const again = await attach(ZIN, E.E002, [d1]);
    expect([again.status, idsOf(again)]).toStrictEqual([200, [d1]]);
    expect(again.body).toStrictEqual(first.body);
  });

  it('Scenario: A resigned employee can receive a document', async () => {
    await s.prisma.employees.update({ where: { id: E.E009 }, data: { status: 2 } });
    const d6 = await file();
    const res = await attach(ZIN, E.E009, [d6]);
    expect([res.status, idsOf(res)]).toStrictEqual([200, [d6]]);
  });
});

describe('add-employee-documents · organization · The checks run in order and refuse as the spec says', () => {
  it('Scenario: no X-Requested-With header → 403 csrf first, also signed out, and nothing is linked', async () => {
    const d1 = await file();
    const signed = await s.raw
      .post(`/api/v1/employees/${E[AUNG]}/documents`)
      .set('Cookie', (await s.signIn(ZIN)).cookie)
      .send({ attachment_ids: [d1] });
    expect([signed.status, signed.body.code]).toStrictEqual([403, ErrorCode.CSRF]);
    const out = await s.raw
      .post(`/api/v1/employees/${E[AUNG]}/documents`)
      .send({ attachment_ids: [d1] });
    expect([out.status, out.body.code]).toStrictEqual([403, ErrorCode.CSRF]);
    expect((await row(d1)).entity_type).toBe('uploads');
  });

  it('Scenario: no session → 401', async () => {
    const res = await s.http
      .post(`/api/v1/employees/${E[AUNG]}/documents`)
      .send({ attachment_ids: [UNKNOWN] });
    expect(res.status).toBe(401);
  });

  it('Scenario: Ko Aung and a Manager without the code → 403 forbidden; "Document viewer" at B3 → 403 company_scope_required', async () => {
    const d1 = await file();
    for (const who of [AUNG, 'E003'] as const) {
      const res = await attach(who, E[AUNG], [d1]);
      expect([res.status, res.body.code]).toStrictEqual([403, ErrorCode.FORBIDDEN]);
    }
    const branch = await attach(HNIN, E[AUNG], [d1]);
    expect([branch.status, branch.body.code]).toStrictEqual([
      403,
      ErrorCode.COMPANY_SCOPE_REQUIRED,
    ]);
    expect((await row(d1)).entity_type).toBe('uploads');
  });

  it('Scenario: body shape — [] too_small, 21 ids too_big, {} invalid_type, "not-a-uuid" invalid_format at attachment_ids[0]', async () => {
    const ids21 = Array.from({ length: 21 }, () => randomUUID());
    const cases: [unknown, { field: string; code: string; params?: unknown }][] = [
      [
        { attachment_ids: [] },
        { field: 'attachment_ids', code: 'too_small', params: { minimum: 1 } },
      ],
      [
        { attachment_ids: ids21 },
        { field: 'attachment_ids', code: 'too_big', params: { maximum: 20 } },
      ],
      [{}, { field: 'attachment_ids', code: 'invalid_type' }],
      [{ attachment_ids: ['not-a-uuid'] }, { field: 'attachment_ids[0]', code: 'invalid_format' }],
    ];
    for (const [body, first] of cases) {
      const res = await post(ZIN, E[AUNG], body);
      expect([res.status, res.body.code]).toStrictEqual([400, ErrorCode.VALIDATION]);
      expect(res.body.errors[0]).toMatchObject(first);
    }
  });

  it('Scenario: an employee who does not exist → 404, the guard first for a non-holder, the file stays staging', async () => {
    const d1 = await file();
    const missing = await attach(ZIN, UNKNOWN, [d1]);
    expect([missing.status, missing.body.code]).toStrictEqual([404, ErrorCode.NOT_FOUND]);
    const notUuid = await attach(ZIN, 'not-a-uuid', [d1]);
    expect([notUuid.status, notUuid.body.code]).toStrictEqual([404, ErrorCode.NOT_FOUND]);
    const refused = await attach(AUNG, UNKNOWN, [d1]);
    expect([refused.status, refused.body.code]).toStrictEqual([403, ErrorCode.FORBIDDEN]);
    expect((await row(d1)).entity_type).toBe('uploads');
  });
});

describe('add-employee-documents · organization · An employee has at most 20 live documents', () => {
  it('Scenario: exactly 20 in one request → 200 with 20 items', async () => {
    await clear(E.E006);
    const ids: string[] = [];
    for (let i = 0; i < 20; i += 1) ids.push(await file({ name: `doc-${i + 1}.pdf` }));
    const res = await attach(ZIN, E.E006, ids);
    expect([res.status, res.body.items]).toStrictEqual([200, expect.any(Array)]);
    expect(res.body.items).toHaveLength(20);
  });

  it('Scenario: the 21st → too_many, still staging; the limit is per employee', async () => {
    const full = E.E007;
    await clear(full);
    await documentsOf(full, 20);
    const d21 = await file({ name: 'doc-21.pdf' });
    invalid(await attach(ZIN, full, [d21]), d21, 'too_many');
    expect((await row(d21)).entity_type).toBe('uploads');
    // Ko Aung is not at his limit, so the same file goes to him.
    const other = await attach(ZIN, E[AUNG], [d21]);
    expect(other.status).toBe(200);
  });

  it('Scenario: 19 + 1 → 200 with 20; 19 + 2 → too_many on the second, the first stays staging', async () => {
    const inside = E.E008;
    await clear(inside);
    await documentsOf(inside, 19);
    const d20 = await file({ name: 'doc-20.pdf' });
    const d21 = await file({ name: 'doc-21.pdf' });
    invalid(await attach(ZIN, inside, [d20, d21]), d21, 'too_many');
    expect((await row(d20)).entity_type).toBe('uploads');
    const res = await attach(ZIN, inside, [d20]);
    expect([res.status, res.body.items]).toStrictEqual([200, expect.any(Array)]);
    expect(res.body.items).toHaveLength(20);
  });

  it('Scenario: the photo and removed rows are not counted; a removed row frees its place', async () => {
    const employee = E.E001;
    await clear(employee);
    await documentsOf(employee, 18);
    await file({ kind: 2, entity: { type: 'employees', id: employee }, name: 'photo.jpg' });
    for (let i = 0; i < 3; i += 1) {
      await file({ entity: { type: 'employees', id: employee }, deleted: true });
    }
    const d19 = await file();
    const d20 = await file();
    const res = await attach(ZIN, employee, [d19, d20]);
    expect(res.status).toBe(200);
    expect(res.body.items).toHaveLength(20);
    // At 20, one soft delete makes room for the next (the removal endpoint has its own tests).
    const gone = idsOf(res)[0];
    await s.prisma.attachments.update({
      where: { id: gone },
      data: { deleted_at: NOW, deleted_by_user_id: U[ZIN] },
    });
    const next = await file();
    expect((await attach(ZIN, employee, [next])).status).toBe(200);
    expect(await liveCount(employee)).toBe(20);
  });

  it('Scenario: two attaches at the same moment at 19 → exactly one 200, one too_many, never 21', async () => {
    const employee = E.E002;
    await clear(employee);
    await documentsOf(employee, 19);
    const d20 = await file({ name: 'doc-20.pdf' });
    const d21 = await file({ name: 'doc-21.pdf' });
    const cookie = (await s.signIn(ZIN)).cookie;
    const send = (id: string) =>
      s.http
        .post(`/api/v1/employees/${employee}/documents`)
        .set('Cookie', cookie)
        .send({
          attachment_ids: [id],
        });
    const [a, b] = await Promise.all([send(d20), send(d21)]);
    expect([a.status, b.status].sort()).toStrictEqual([200, 422]);
    const refused = a.status === 422 ? a : b;
    expect(refused.body.code).toBe(ErrorCode.ATTACHMENT_INVALID);
    expect(refused.body.context.reason).toBe('too_many');
    expect(await liveCount(employee)).toBe(20);
  });
});

describe('add-employee-documents · organization · Every attached document leaves one employee.document_add row without a branch', () => {
  it('Scenario: two files, two rows — branch NULL (Ko Aung works at B3), after_data exactly the id and the name', async () => {
    await clear(E[AUNG]);
    const d1 = await file({ name: 'nrc-front.pdf', at: '2026-10-05T10:05:00' });
    const d2 = await file({ name: 'contract-aung.pdf', at: '2026-10-05T10:06:00' });
    const res = await attach(ZIN, E[AUNG], [d1, d2]);
    expect(res.status).toBe(200);
    // Rows of one clock instant tie on `occurred_at` and their uuidv7 breaks the tie at random: look them up by file.
    const rows = await addRowsOf([d1, d2]);
    expect(rows).toHaveLength(2);
    expect(rows.map((r) => r.after_data)).toStrictEqual([
      { attachment_id: d1, file_name: 'nrc-front.pdf' },
      { attachment_id: d2, file_name: 'contract-aung.pdf' },
    ]);
    for (const r of rows) {
      expect(r).toMatchObject({
        source: 1,
        actor_user_id: U[ZIN],
        entity_type: 'employees',
        entity_id: E[AUNG],
        branch_id: null,
        reason: null,
        before_data: null,
      });
    }
    expect(JSON.stringify(rows)).not.toMatch(/X-Amz|storage_key|att\/20|https?:/);
  });

  it('Scenario: a repeat writes nothing, and only the new file of a mixed request is audited', async () => {
    const employee = E.E006;
    await clear(employee);
    const d1 = await file();
    const d2 = await file();
    await attach(ZIN, employee, [d1]);
    const afterFirst = (await addRows()).length;
    await attach(ZIN, employee, [d1]);
    expect(await addRows()).toHaveLength(afterFirst);
    await attach(ZIN, employee, [d1, d2]);
    expect(await addRows()).toHaveLength(afterFirst + 1);
    expect(await addRowsOf([d2])).toHaveLength(1);
    expect(await addRowsOf([d1])).toHaveLength(1);
  });

  it('Scenario: a refusal (too_many, 403, 422) writes nothing', async () => {
    const before = (await addRows()).length;
    const d1 = await file();
    const bad = await file({ kind: 3, name: 'customers.csv' });
    await attach(AUNG, E[AUNG], [d1]);
    await attach(ZIN, E[AUNG], [d1, bad]);
    expect(await addRows()).toHaveLength(before);
  });

  it('Scenario: a forced audit failure → 500 internal_error, the file is still staging and no row exists', async () => {
    const before = (await addRows()).length;
    const d1 = await file();
    const emit = vi.spyOn(s.app.get(Audit), 'emit').mockRejectedValue(new Error('audit is down'));
    try {
      const res = await attach(ZIN, E[AUNG], [d1]);
      expect([res.status, res.body.code]).toStrictEqual([500, ErrorCode.INTERNAL_ERROR]);
    } finally {
      emit.mockRestore();
    }
    expect((await row(d1)).entity_type).toBe('uploads');
    expect(await addRows()).toHaveLength(before);
  });
});
