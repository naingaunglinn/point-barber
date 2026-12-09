import { randomUUID } from 'node:crypto';

import { AttachmentKind, AuditSource, ExpenseCategorySystemCode, ScopeType } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';

import type { PrismaService } from '../../src/common/database/prisma.service.js';
import { type TestPerson, createPerson, testCompany } from '../helpers/people.js';
import { assignRole } from '../helpers/roles.js';

// add-audit-log-screen task 2.1 — test builders for audit rows and the test users of the spec (spec-fixtures §10.9).
// The rows are built, never seeded; `audit_events` is append-only, so nothing here deletes. The ids are fixed so the
// order of two rows that share an instant is a fact (R6t sorts after R6): `id` descends after `occurred_at`.

const { B1, B3 } = FIXTURE_IDS.branches;
const U = FIXTURE_IDS.users;

/** A uuid whose last digits are `n` — fixed, so a test names its rows. */
const rowId = (n: number): string => `0197f4a0-0000-7000-8000-${String(n).padStart(12, '0')}`;

export const AUDIT_IDS = {
  R1: rowId(1),
  R2: rowId(2),
  R3: rowId(3),
  R4: rowId(4),
  R5: rowId(5),
  R6: rowId(6),
  R6t: rowId(7),
  R7: rowId(8),
  P1: rowId(11),
  P2: rowId(12),
  P3: rowId(13),
  P4: rowId(14),
  P5: rowId(15),
  P6: rowId(16),
  P7: rowId(17),
  P8: rowId(18),
} as const;
export type AuditRowName = keyof typeof AUDIT_IDS;

/** One request id for R6, R6t and R7 (the finish and its trigger row — F-P8-02). */
export const FINISH_REQUEST_ID = '0197f4a0-0000-7000-9000-000000000006';
/** The device label of the session of R1 (spec-fixtures §10.9). */
export const R1_DEVICE = 'Windows · Chrome';
/** An entity id for each business entity of the rows. */
export const ENTITY = {
  customerMaSu: '0197f4a0-0000-7000-a000-000000000001',
  customerKoPhyo: '0197f4a0-0000-7000-a000-000000000002',
  sale: '0197f4a0-0000-7000-a000-000000000003',
} as const;

/** `YYYY-MM-DD` and `HH:mm` Myanmar time as the instant. */
export const mmt = (date: string, time: string): Date => new Date(`${date}T${time}:00+06:30`);

/** A before / after image: plain JSON, so Prisma accepts it as an input value. */
type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };
type JsonImage = { [key: string]: JsonValue };

export interface AuditRowInput {
  readonly id: string;
  readonly at: Date;
  readonly actor: string | null;
  readonly session?: string | null;
  readonly source?: number;
  readonly action: string;
  readonly entityType: string;
  readonly entityId?: string | null;
  readonly branch: string | null;
  readonly before?: JsonImage | null;
  readonly after?: JsonImage | null;
  readonly reason?: string | null;
  readonly requestId?: string | null;
}

export async function insertAuditRow(prisma: PrismaService, row: AuditRowInput): Promise<string> {
  await prisma.audit_events.create({
    data: {
      id: row.id,
      occurred_at: row.at,
      actor_user_id: row.actor,
      actor_session_id: row.session ?? null,
      source: row.source ?? AuditSource.APP,
      action: row.action,
      entity_type: row.entityType,
      entity_id: row.entityId ?? null,
      branch_id: row.branch,
      // A JSON null is not a SQL NULL in Prisma; an absent image is the column's NULL.
      ...(row.before === undefined || row.before === null ? {} : { before_data: row.before }),
      ...(row.after === undefined || row.after === null ? {} : { after_data: row.after }),
      reason: row.reason ?? null,
      request_id: row.requestId ?? null,
    },
  });
  return row.id;
}

/** R1 … R6t of spec-fixtures §10.9, on Monday 05/Oct/2026. R1's session carries the device label "Windows · Chrome". */
export async function insertSpecRows(prisma: PrismaService): Promise<void> {
  const session = randomUUID();
  await prisma.user_sessions.create({
    data: {
      id: session,
      user_id: U.E001,
      token_hash: `audit-r1-${session}`,
      login_method: 1,
      device_label: R1_DEVICE,
    },
  });
  const day = '2026-10-05';
  await insertAuditRow(prisma, {
    id: AUDIT_IDS.R1,
    at: mmt(day, '09:10'),
    actor: U.E001,
    session,
    action: 'branch.update',
    entityType: 'branches',
    entityId: B3,
    branch: B3,
    before: { phone: null },
    after: { phone: '09 7700 0003' },
  });
  await insertAuditRow(prisma, {
    id: AUDIT_IDS.R2,
    at: mmt(day, '09:20'),
    actor: U.E001,
    action: 'branch.update',
    entityType: 'branches',
    entityId: B1,
    branch: B1,
    before: { phone: null },
    after: { phone: '09 7700 0001' },
  });
  await insertAuditRow(prisma, {
    id: AUDIT_IDS.R3,
    at: mmt(day, '09:30'),
    actor: U.E002,
    action: 'customer.update',
    entityType: 'customers',
    entityId: ENTITY.customerMaSu,
    branch: null,
    before: { name: 'Ma Su' },
    after: { name: 'Daw Su' },
  });
  await insertAuditRow(prisma, {
    id: AUDIT_IDS.R4,
    at: mmt(day, '09:40'),
    actor: U.E001,
    action: 'customer.update',
    entityType: 'customers',
    entityId: ENTITY.customerKoPhyo,
    branch: null,
    before: { name: 'Ko Phyo' },
    after: { name: 'U Phyo' },
  });
  await insertAuditRow(prisma, {
    id: AUDIT_IDS.R5,
    at: mmt(day, '09:50'),
    actor: U.E002,
    action: 'visit.start',
    entityType: 'visits',
    entityId: randomUUID(),
    branch: B1,
    after: { status: 1 },
  });
  await insertAuditRow(prisma, {
    id: AUDIT_IDS.R6,
    at: mmt(day, '10:42'),
    actor: U.E004,
    action: 'sale.finish',
    entityType: 'sales',
    entityId: ENTITY.sale,
    branch: B3,
    before: { status: 1 },
    after: { status: 2 },
    requestId: FINISH_REQUEST_ID,
  });
  await insertAuditRow(prisma, {
    id: AUDIT_IDS.R6t,
    at: mmt(day, '10:42'),
    actor: U.E004,
    source: AuditSource.DB_TRIGGER,
    action: 'UPDATE',
    entityType: 'sales',
    entityId: ENTITY.sale,
    branch: B3,
    before: { status: 1 },
    after: { status: 2 },
    requestId: FINISH_REQUEST_ID,
  });
}

/** The id of the SALARY system expense category; made when the database has none (Part 7 starter data). */
export async function salaryCategoryId(prisma: PrismaService): Promise<string> {
  const found = await prisma.expense_categories.findFirst({
    where: { system_code: ExpenseCategorySystemCode.SALARY },
    select: { id: true },
  });
  if (found !== null) return found.id;
  const id = randomUUID();
  await prisma.expense_categories.create({
    data: {
      id,
      company_id: await testCompany(prisma),
      name_mm: 'Salary',
      name_en: 'Salary',
      system_code: ExpenseCategorySystemCode.SALARY,
    },
  });
  return id;
}

/**
 * An `employees` kind-1 attachment (a staff document) — the row P4 points at. `uploaded_by_user_id` is U Kyaw Zin;
 * the storage key is unique per call.
 */
export async function employeeDocument(prisma: PrismaService): Promise<string> {
  const id = randomUUID();
  await prisma.attachments.create({
    data: {
      id,
      company_id: await testCompany(prisma),
      entity_type: 'employees',
      entity_id: FIXTURE_IDS.employees.E004,
      kind: AttachmentKind.DOCUMENT,
      storage_key: `test/audit/${id}`,
      file_name: 'nrc.pdf',
      mime_type: 'application/pdf',
      size_bytes: 1024n,
      uploaded_by_user_id: U.E001,
    },
  });
  return id;
}

/** P1 … P8 and R7 of spec-fixtures §10.9, on 05/Oct (the private rows). */
export async function insertPrivateRows(prisma: PrismaService): Promise<void> {
  const day = '2026-10-05';
  const document = await employeeDocument(prisma);
  const salary = await salaryCategoryId(prisma);
  const advance = { accounting_type: 2, amount: 50_000 };
  await insertAuditRow(prisma, {
    id: AUDIT_IDS.R7,
    at: mmt(day, '10:43'),
    actor: U.E004,
    action: 'payroll.review',
    entityType: 'payroll_runs',
    entityId: randomUUID(),
    branch: B3,
    after: { status: 1 },
    requestId: FINISH_REQUEST_ID,
  });
  await insertAuditRow(prisma, {
    id: AUDIT_IDS.P1,
    at: mmt(day, '11:00'),
    actor: U.E001,
    source: AuditSource.DB_TRIGGER,
    action: 'INSERT',
    entityType: 'payroll_runs',
    entityId: randomUUID(),
    branch: null,
    after: { status: 1 },
  });
  await insertAuditRow(prisma, {
    id: AUDIT_IDS.P2,
    at: mmt(day, '11:05'),
    actor: U.E001,
    source: AuditSource.DB_TRIGGER,
    action: 'UPDATE',
    entityType: 'cash_outs',
    entityId: randomUUID(),
    branch: B3,
    before: { ...advance, note: 'a' },
    after: { ...advance, note: 'b' },
  });
  await insertAuditRow(prisma, {
    id: AUDIT_IDS.P3,
    at: mmt(day, '11:10'),
    actor: U.E001,
    action: 'employee.document_view',
    entityType: 'employees',
    entityId: FIXTURE_IDS.employees.E004,
    branch: null,
  });
  await insertAuditRow(prisma, {
    id: AUDIT_IDS.P4,
    at: mmt(day, '11:15'),
    actor: U.E001,
    action: 'attachment.remove',
    entityType: 'attachments',
    entityId: document,
    branch: null,
  });
  await insertAuditRow(prisma, {
    id: AUDIT_IDS.P5,
    at: mmt(day, '11:20'),
    actor: U.E001,
    source: AuditSource.DB_TRIGGER,
    action: 'INSERT',
    entityType: 'expenses',
    entityId: randomUUID(),
    branch: B3,
    after: { category_id: salary, source: 1, amount: 400_000 },
  });
  await insertAuditRow(prisma, {
    id: AUDIT_IDS.P6,
    at: mmt(day, '11:25'),
    actor: U.E001,
    source: AuditSource.DB_TRIGGER,
    action: 'INSERT',
    entityType: 'expenses',
    entityId: randomUUID(),
    branch: B3,
    after: { category_id: randomUUID(), source: 1, amount: 30_000 },
  });
  await insertAuditRow(prisma, {
    id: AUDIT_IDS.P7,
    at: mmt(day, '11:30'),
    actor: U.E003,
    source: AuditSource.DB_TRIGGER,
    action: 'INSERT',
    entityType: 'cash_outs',
    entityId: randomUUID(),
    branch: B1,
    after: advance,
  });
  await insertAuditRow(prisma, {
    id: AUDIT_IDS.P8,
    at: mmt(day, '11:35'),
    actor: U.E002,
    action: 'cash_out.create',
    entityType: 'cash_outs',
    entityId: randomUUID(),
    branch: B3,
    after: advance,
  });
}

// ———— the test users ————

/** The codes the catalogue lacks on main; the builders insert them into the test database's `permissions` table. */
export const MISSING_CODES = [
  { code: 'employee.documents', module: 'employee', action: 'documents' },
] as const;

/** Makes sure each code of MISSING_CODES is a row of `permissions` (a code the catalogue gains later is left alone). */
export async function ensureTestPermissions(prisma: PrismaService): Promise<void> {
  for (const entry of MISSING_CODES) {
    const exists = await prisma.permissions.findUnique({ where: { code: entry.code } });
    if (exists === null) await prisma.permissions.create({ data: { id: randomUUID(), ...entry } });
  }
}

export type AuditUserName =
  'auditor' | 'payAuditor' | 'advanceAuditor' | 'docsAuditor' | 'b1PayAuditor';

export interface AuditTestUsers {
  readonly auditor: TestPerson;
  readonly payAuditor: TestPerson;
  readonly advanceAuditor: TestPerson;
  readonly docsAuditor: TestPerson;
  readonly b1PayAuditor: TestPerson;
}

/**
 * The test-only users of the spec, each holding a test role through one assignment: Auditor (`audit.view`, company),
 * Pay auditor (+ `payroll.view`), Advance auditor (+ `receivable.issue`), Docs auditor (+ `employee.documents`) and a
 * user with `audit.view` at B1 and `payroll.view` for the company (owner AL-A = A — two assignments, one each).
 */
export async function createAuditUsers(prisma: PrismaService): Promise<AuditTestUsers> {
  await ensureTestPermissions(prisma);
  const company = await testCompany(prisma);
  const make = async (
    name: string,
    codes: readonly string[],
    scope: ScopeType = ScopeType.COMPANY,
    branchIds: readonly string[] = [],
  ): Promise<TestPerson> => {
    const person = await createPerson(prisma, company);
    await assignRole(prisma, { name, employeeId: person.employeeId, codes, scope, branchIds });
    return person;
  };
  const b1PayAuditor = await make('Audit at B1', ['audit.view'], ScopeType.BRANCHES, [B1]);
  await assignRole(prisma, {
    name: 'Pay view',
    employeeId: b1PayAuditor.employeeId,
    codes: ['payroll.view'],
    scope: ScopeType.COMPANY,
  });
  return {
    auditor: await make('Auditor', ['audit.view']),
    payAuditor: await make('Pay auditor', ['audit.view', 'payroll.view']),
    advanceAuditor: await make('Advance auditor', ['audit.view', 'receivable.issue']),
    docsAuditor: await make('Docs auditor', ['audit.view', 'employee.documents']),
    b1PayAuditor,
  };
}
