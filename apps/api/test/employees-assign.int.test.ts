import { ScopeType, branchAssignmentSchema, businessDateOf } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { addCodeToRole } from './helpers/branches.js';
import { createPerson, testCompany } from './helpers/people.js';
import { assignRole } from './helpers/roles.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-employee-management task 6.1 — organization spec "A branch assignment is added with
// employee.branch_assign covering the target branch and reaching the employee" (P1.EMP.07 · P1-RULE-11 ·
// F-P1-04 · design D2 / D3). Monday 05/Oct/2026 at 9:40 AM MMT.
const E = FIXTURE_IDS.employees;
const { B1, B2, B3 } = FIXTURE_IDS.branches;
type Caller = { readonly cookie: string };
let t: SeededApp;
let kyawZin: Caller;
let hnin: Caller;
let aung: Caller;
let koLin: string;

beforeAll(async () => {
  t = await startSeededApp({ now: new Date('2026-10-05T09:40:00+06:30') });
  await addCodeToRole(t.prisma, 'Manager', 'employee.branch_assign');
  [kyawZin, hnin, aung] = await Promise.all([t.signIn('E001'), t.signIn('E002'), t.signIn('E004')]);
  // Ko Lin: created without a branch.
  koLin = (await createPerson(t.prisma, await testCompany(t.prisma))).employeeId;
});
afterAll(async () => {
  await t.close();
});

const assign = (employeeId: string, body: object, caller: Caller = kyawZin) =>
  t.http.post(`/api/v1/employees/${employeeId}/branches`).set('Cookie', caller.cookie).send(body);
const rowsOf = (employeeId: string) =>
  t.prisma.employee_branches.findMany({ where: { employee_id: employeeId } });
const auditOf = (res: { headers: Record<string, unknown> }) =>
  t.prisma.audit_events.findMany({ where: { request_id: res.headers['x-request-id'] as string } });
const day = (value: Date | null) => (value === null ? null : businessDateOf(value));

describe('add-employee-management · organization · A branch assignment is added', () => {
  it('Scenario: Ko Lin joins B3 — 201, Location, today as the start, one audit row of the branch', async () => {
    const res = await assign(koLin, { branch_id: B3 });
    expect(res.status).toBe(201);
    const body = branchAssignmentSchema.parse(res.body);
    expect([body.branch.code, body.effective_from, body.effective_to]).toStrictEqual([
      'B3',
      '2026-10-05',
      null,
    ]);
    expect(res.headers.location).toBe(`/api/v1/employees/${koLin}/branches/${body.id}`);
    const audit = await auditOf(res);
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ action: 'employee.branch_assign', branch_id: B3, source: 1 });
  });

  it('Scenario: Ma Hnin (B3) cannot take Ko Htet (B1 only) to B3, nor Ko Min to B1', async () => {
    const first = await assign(E.E006, { branch_id: B3, effective_from: '2026-10-12' }, hnin);
    expect([first.status, first.body.code]).toStrictEqual([403, 'forbidden']);
    expect(await rowsOf(E.E006)).toHaveLength(1);
    const second = await assign(E.E005, { branch_id: B1 }, hnin);
    expect([second.status, second.body.code]).toStrictEqual([403, 'forbidden']);
  });

  it('Scenario: an employee with no active assignment is reached by company scope only', async () => {
    const refused = await assign(E.E009, { branch_id: B3, effective_from: '2026-10-05' }, hnin);
    expect([refused.status, refused.body.code]).toStrictEqual([403, 'forbidden']);
    expect(await rowsOf(E.E009)).toHaveLength(1);
    // A branch he left can be joined again: the same request from U Kyaw Zin.
    const res = await assign(E.E009, { branch_id: B3, effective_from: '2026-10-05' });
    expect(res.status).toBe(201);
    const rows = await rowsOf(E.E009);
    expect(rows.map((row) => day(row.effective_to)).sort()).toStrictEqual(['2026-09-30', null]);
  });

  it('Scenario: the company admin takes Ko Htet to B3', async () => {
    const res = await assign(E.E006, { branch_id: B3, effective_from: '2026-10-12' });
    expect(res.status).toBe(201);
    expect(branchAssignmentSchema.parse(res.body).effective_from).toBe('2026-10-12');
    const open = (await rowsOf(E.E006)).filter((row) => row.effective_to === null);
    expect(open.map((row) => row.branch_id).sort()).toStrictEqual([B1, B3].sort());
  });

  it('Scenario: already open — 409 with context.field, nothing written, no audit row', async () => {
    const res = await assign(E.E004, { branch_id: B3 });
    expect([res.status, res.body.code, res.body.context]).toStrictEqual([
      409,
      'already_exists',
      { field: 'branch_id' },
    ]);
    expect(await rowsOf(E.E004)).toHaveLength(1);
    expect(await auditOf(res)).toHaveLength(0);
  });

  it('Scenario: the same start date — 409 already_exists, though the old row is ended', async () => {
    const person = await createPerson(t.prisma, await testCompany(t.prisma), {
      branches: [{ id: B3, from: '2026-09-01', to: '2026-09-30' }],
    });
    const res = await assign(person.employeeId, { branch_id: B3, effective_from: '2026-09-01' });
    expect([res.status, res.body.code]).toStrictEqual([409, 'already_exists']);
    expect(await rowsOf(person.employeeId)).toHaveLength(1);
  });

  it('Scenario: unknown branch 404, unknown employee 404, Ko Aung (Barber) assigns himself 403', async () => {
    const branch = await assign(E.E004, { branch_id: '00000000-0000-7000-8000-00000000dead' });
    expect([branch.status, branch.body.code]).toStrictEqual([404, 'not_found']);
    const employee = await assign('00000000-0000-7000-8000-00000000dead', { branch_id: B3 });
    expect([employee.status, employee.body.code]).toStrictEqual([404, 'not_found']);
    const self = await assign(E.E004, { branch_id: B1 }, aung);
    expect([self.status, self.body.code]).toStrictEqual([403, 'forbidden']);
  });

  it('Scenario: Ma Hnin ([B1, B3]) takes Ko Min (B3) to B1 from 12/Oct', async () => {
    await assignRole(t.prisma, {
      name: 'Branch assigner',
      employeeId: E.E002,
      codes: ['employee.branch_assign'],
      scope: ScopeType.BRANCHES,
      branchIds: [B1],
    });
    const res = await assign(E.E005, { branch_id: B1, effective_from: '2026-10-12' }, hnin);
    expect(res.status).toBe(201);
    const body = branchAssignmentSchema.parse(res.body);
    expect([body.branch.code, body.effective_from]).toStrictEqual(['B1', '2026-10-12']);
  });
});

// add-employee-management — owner CN3-B = A, 07/Dec/2026 (point-sdd #92 · Part 1 v1.15): P1.EMP.07 refuses an
// INACTIVE target branch with 422 `branch_inactive`, so P1-RULE-09 (no active assignment on an inactive branch)
// holds. Written first: they fail until the check is in `EmployeeAssignments.assign`.
describe('add-employee-management · organization · A branch assignment refuses an INACTIVE branch', () => {
  const setStatus = (status: 0 | 1) =>
    t.prisma.branches.update({ where: { id: B2 }, data: { status } });
  afterAll(async () => {
    await setStatus(1);
  });

  it('Scenario: Ko Lin to the INACTIVE B2 — 422 branch_inactive, nothing written, no audit row', async () => {
    await setStatus(0);
    const before = await rowsOf(koLin);
    const res = await assign(koLin, { branch_id: B2 });
    expect([res.status, res.body.code]).toStrictEqual([422, 'branch_inactive']);
    expect(await rowsOf(koLin)).toHaveLength(before.length);
    expect(await auditOf(res)).toHaveLength(0);
  });

  it('Scenario: a dated-ahead assignment to the INACTIVE branch is refused the same way', async () => {
    const res = await assign(koLin, { branch_id: B2, effective_from: '2026-11-02' });
    expect([res.status, res.body.code]).toStrictEqual([422, 'branch_inactive']);
  });

  it('Scenario: the same request to the branch once it is ACTIVE again — 201', async () => {
    await setStatus(1);
    const res = await assign(koLin, { branch_id: B2 });
    expect(res.status).toBe(201);
    expect(branchAssignmentSchema.parse(res.body).branch.code).toBe('B2');
  });
});
