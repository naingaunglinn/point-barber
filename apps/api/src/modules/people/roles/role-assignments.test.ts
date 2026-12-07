import { RoleStatus, ScopeType, type RoleAssignmentInput } from '@point/shared';
import { describe, expect, it } from 'vitest';

import { GrantSet, type AssignmentRow } from '../../../common/access/grant-set.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { RequestContext } from '../../../common/http/request-context.js';
import type {
  NewRoleAssignment,
  RoleAssignRepository,
  RoleWithCodes,
} from '../repositories/role-assign.repository.js';
import type { CompanyAdmin } from './company-admin.js';
import { RoleAssignments } from './role-assignments.js';

// add-employee-management task 3.6 — the no-escalation rule of `RoleAssignments.assign` (P1-RULE-12 ·
// D-ROLE-05 · API-PERM-06): who may give which role at which scope, and what is written. No database.
const NOW = new Date('2026-10-05T03:00:00Z');
const B1 = '0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e01';
const B3 = '0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e03';
const BARBER = '0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5f01';
const ADMIN = '0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5f02';
const EDITOR = '0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5f03';
const ROLES: RoleWithCodes[] = [
  { id: BARBER, codes: [] },
  { id: ADMIN, codes: ['role.assign', 'employee.create', 'employee.update'] },
  { id: EDITOR, codes: ['employee.update'] },
];

const row = (code: string, scope_type: number, branch_ids: string[] = []): AssignmentRow => ({
  code,
  module: code.split('.')[0] ?? code,
  scope_type,
  revoked_at: null,
  permission_archived_at: null,
  role_archived_at: null,
  role_status: RoleStatus.ACTIVE,
  branch_ids,
});

// Ma Hnin: `role.assign` at B3 and employee.update at B3. U Kyaw Zin is the company admin (the fake says so).
const MA_HNIN = GrantSet.build(
  {
    assignments: [row('role.assign', ScopeType.BRANCHES, [B3]), row('employee.update', 2, [B3])],
    branches: [],
  },
  '2026-10-05',
);
const NO_ASSIGN = GrantSet.build(
  { assignments: [row('employee.update', 1)], branches: [] },
  '2026-10-05',
);
const KYAW_ZIN = GrantSet.build(
  { assignments: [row('role.assign', 1), row('employee.update', 1)], branches: [] },
  '2026-10-05',
);

function run(grants: GrantSet, items: RoleAssignmentInput[], isAdmin = false) {
  const written: NewRoleAssignment[] = [];
  const service = new RoleAssignments(
    {
      activeRolesWithCodes: (_tx: Tx, _company: string, ids: string[]) =>
        Promise.resolve(ROLES.filter((role) => ids.includes(role.id))),
      insert: (_tx: Tx, assignment: NewRoleAssignment) => {
        written.push(assignment);
        return Promise.resolve();
      },
    } as unknown as RoleAssignRepository,
    { isCompanyAdmin: () => Promise.resolve(isAdmin) } as unknown as CompanyAdmin,
  );
  const result = RequestContext.run({ request_id: 'r1', employee_id: 'caller', grants }, () =>
    service.assign({} as Tx, { companyId: 'c1', employeeId: 'e1', items, now: NOW }),
  );
  return { result, written };
}

const refusal = async (promise: Promise<unknown>): Promise<ProblemException> => {
  try {
    await promise;
  } catch (error) {
    if (error instanceof ProblemException) return error;
    throw error;
  }
  throw new Error('not refused');
};

describe('RoleAssignments.assign', () => {
  it('the admin gives any role, at company scope or at a branch', async () => {
    const { result, written } = run(
      KYAW_ZIN,
      [
        { role_id: ADMIN, scope_type: 1 },
        { role_id: BARBER, scope_type: 2, branch_ids: [B3, B3] },
      ],
      true,
    );
    expect((await result).map((role) => role.branch_ids)).toStrictEqual([[], [B3]]);
    expect(written.map((item) => item.scopeType)).toStrictEqual([1, 2]);
    expect(written[1]?.branchIds).toHaveLength(1);
  });

  it('a manager cannot give the Admin role: 403 forbidden, nothing written', async () => {
    const { result, written } = run(MA_HNIN, [{ role_id: ADMIN, scope_type: 1 }]);
    const problem = await refusal(result);
    expect([problem.code, problem.status]).toStrictEqual(['forbidden', 403]);
    expect(written).toStrictEqual([]);
  });

  it('a manager gives a role without codes, and a role she holds at her own branch', async () => {
    const { result, written } = run(MA_HNIN, [
      { role_id: BARBER, scope_type: 2, branch_ids: [B3] },
      { role_id: EDITOR, scope_type: 2, branch_ids: [B3] },
    ]);
    await result;
    expect(written).toHaveLength(2);
  });

  it('a branch outside her scope, or a company scope for a code held only at a branch, is 403', async () => {
    const outside = run(MA_HNIN, [{ role_id: EDITOR, scope_type: 2, branch_ids: [B1] }]);
    expect((await refusal(outside.result)).status).toBe(403);
    const company = run(MA_HNIN, [{ role_id: EDITOR, scope_type: 1 }]);
    expect((await refusal(company.result)).status).toBe(403);
  });

  // P1.EMP.11 · P1-RULE-13: the assigned branches must lie inside the caller's `role.assign` scope,
  // and a company assignment needs `role.assign` at company scope — for every role, codes or not.
  it('a role without codes at a branch outside her role.assign scope is 403, nothing written', async () => {
    const { result, written } = run(MA_HNIN, [
      { role_id: BARBER, scope_type: 2, branch_ids: [B1] },
    ]);
    const problem = await refusal(result);
    expect([problem.code, problem.status]).toStrictEqual(['forbidden', 403]);
    expect(written).toStrictEqual([]);
  });

  it('a role without codes at company scope from a branch-scope caller is 403', async () => {
    const { result, written } = run(MA_HNIN, [{ role_id: BARBER, scope_type: 1 }]);
    const problem = await refusal(result);
    expect([problem.code, problem.status]).toStrictEqual(['forbidden', 403]);
    expect(written).toStrictEqual([]);
  });

  it('a role without codes inside her role.assign scope is given', async () => {
    const { result, written } = run(MA_HNIN, [
      { role_id: BARBER, scope_type: 2, branch_ids: [B3] },
    ]);
    expect(await result).toMatchObject([{ role_id: BARBER, scope_type: 2, branch_ids: [B3] }]);
    expect(written).toHaveLength(1);
  });

  it('a role whose codes she holds at a branch her role.assign does not reach is 403', async () => {
    const wider = GrantSet.build(
      {
        assignments: [
          row('role.assign', ScopeType.BRANCHES, [B3]),
          row('employee.update', ScopeType.BRANCHES, [B1, B3]),
        ],
        branches: [],
      },
      '2026-10-05',
    );
    const { result, written } = run(wider, [{ role_id: EDITOR, scope_type: 2, branch_ids: [B1] }]);
    expect((await refusal(result)).status).toBe(403);
    expect(written).toStrictEqual([]);
  });

  it('without role.assign: 403 with context.required, even for a role without codes', async () => {
    const { result, written } = run(NO_ASSIGN, [{ role_id: BARBER, scope_type: 1 }]);
    const problem = await refusal(result);
    expect(problem.status).toBe(403);
    expect(problem.options.context).toStrictEqual({ required: 'role.assign' });
    expect(written).toStrictEqual([]);
  });

  it('an unknown or archived role is 404; the same role twice is 409', async () => {
    const unknown = run(KYAW_ZIN, [{ role_id: B1, scope_type: 1 }], true);
    expect((await refusal(unknown.result)).status).toBe(404);
    const twice = run(
      KYAW_ZIN,
      [
        { role_id: BARBER, scope_type: 1 },
        { role_id: BARBER, scope_type: 2, branch_ids: [B1] },
      ],
      true,
    );
    const problem = await refusal(twice.result);
    expect([problem.code, problem.status]).toStrictEqual(['already_exists', 409]);
    expect(twice.written).toStrictEqual([]);
  });

  it('no items: nothing is checked and nothing is written', async () => {
    const { result } = run(NO_ASSIGN, []);
    expect(await result).toStrictEqual([]);
  });
});
