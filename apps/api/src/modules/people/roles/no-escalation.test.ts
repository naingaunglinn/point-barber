import { ScopeType } from '@point/shared';
import { describe, expect, it } from 'vitest';

import { type AssignmentRow, GrantSet } from '../../../common/access/grant-set.js';
import { type Caller, NoEscalation } from './no-escalation.js';

// add-role-permission-matrix task 3.9 — the seven cases of design D3 (P1-RULE-12 · ADR-011 #6a ·
// D-ROLE-04 · reading 1): `canGrant` for an assignment, `canPutInRole` for the added codes of a role.

const B1 = 'b1';
const B2 = 'b2';
const B3 = 'b3';

const row = (code: string, scope: number, branchIds: string[] = []): AssignmentRow => ({
  code,
  module: code.split('.')[0] ?? code,
  scope_type: scope,
  revoked_at: null,
  permission_archived_at: null,
  role_archived_at: null,
  role_status: 1,
  branch_ids: branchIds,
});
const caller = (isCompanyAdmin: boolean, ...rows: AssignmentRow[]): Caller => ({
  isCompanyAdmin,
  grants: GrantSet.build({ assignments: rows, branches: [] }, '2026-10-05'),
});
const at = (...branch_ids: string[]) => ({ scope_type: ScopeType.BRANCHES, branch_ids }) as const;
const COMPANY = { scope_type: ScopeType.COMPANY } as const;

const MANAGER_CODES = ['employee.view', 'branch.view', 'role.assign'];
const manager = caller(false, ...MANAGER_CODES.map((code) => row(code, ScopeType.BRANCHES, [B3])));

describe('NoEscalation.canGrant (task 3.9 · design D3)', () => {
  it('1 · a company admin gives anything, at any scope', () => {
    const admin = caller(true);
    expect(NoEscalation.canGrant(admin, ['company.update', 'role.assign'], COMPANY)).toBe(true);
    expect(NoEscalation.canGrant(admin, ['employee.view'], at(B1, B2, B3))).toBe(true);
  });

  it('2 · a manager gives the codes she holds, at her branch', () => {
    expect(NoEscalation.canGrant(manager, ['employee.view', 'branch.view'], at(B3))).toBe(true);
  });

  it('3 · one code missing refuses the whole set', () => {
    expect(NoEscalation.canGrant(manager, ['employee.view', 'company.update'], at(B3))).toBe(false);
    expect(NoEscalation.canGrant(manager, ['company.update'], at(B3))).toBe(false);
  });

  it('4 · a code held at B3 only is refused for an assignment at [B3, B1]', () => {
    expect(NoEscalation.canGrant(manager, ['employee.view'], at(B3, B1))).toBe(false);
    expect(NoEscalation.canGrant(manager, ['employee.view'], at(B1))).toBe(false);
  });

  it('5 · a code held through two roles at two branches is the union', () => {
    const both = caller(
      false,
      row('employee.view', ScopeType.BRANCHES, [B3]),
      row('employee.view', ScopeType.BRANCHES, [B1]),
    );
    expect(NoEscalation.canGrant(both, ['employee.view'], at(B3, B1))).toBe(true);
    expect(NoEscalation.canGrant(both, ['employee.view'], at(B3, B2))).toBe(false);
  });

  it('6 · scope 1 needs a company-scope grant of each code; a branch-only holder is refused', () => {
    expect(NoEscalation.canGrant(manager, ['employee.view'], COMPANY)).toBe(false);
    const company = caller(false, row('employee.view', ScopeType.COMPANY));
    expect(NoEscalation.canGrant(company, ['employee.view'], COMPANY)).toBe(true);
    // A company-scope grant covers every branch.
    expect(NoEscalation.canGrant(company, ['employee.view'], at(B1, B2, B3))).toBe(true);
  });

  it('7 · role.assign wider than the codes: the "Assigner" holds role.assign at B1 and B3, the rest at B3', () => {
    const assigner = caller(
      false,
      row('role.assign', ScopeType.BRANCHES, [B1]),
      row('role.assign', ScopeType.BRANCHES, [B3]),
      row('employee.view', ScopeType.BRANCHES, [B3]),
    );
    expect(NoEscalation.canGrant(assigner, ['employee.view'], at(B1))).toBe(false);
    expect(NoEscalation.canGrant(assigner, ['employee.view'], at(B3))).toBe(true);
  });

  it('an empty set of codes is nothing to give', () => {
    expect(NoEscalation.canGrant(manager, [], at(B1))).toBe(true);
  });
});

describe('NoEscalation.canPutInRole (task 3.9 · design D3 · reading 1)', () => {
  it('a company admin is exempt', () => {
    expect(NoEscalation.canPutInRole(caller(true), ['company.update'])).toBe(true);
  });

  it('a code held at any scope may be put in a role; one the caller lacks may not', () => {
    const builder = caller(
      false,
      row('employee.view', ScopeType.BRANCHES, [B1]),
      row('role.create', ScopeType.COMPANY),
    );
    expect(NoEscalation.canPutInRole(builder, ['employee.view'])).toBe(true);
    expect(NoEscalation.canPutInRole(builder, ['employee.view', 'company.update'])).toBe(false);
  });

  it('an empty set is always allowed (removing codes is not a grant)', () => {
    expect(NoEscalation.canPutInRole(caller(false), [])).toBe(true);
  });

  it('four role codes in one role do not make an admin: the flag, not the codes, decides', () => {
    const four = caller(
      false,
      ...['role.view', 'role.create', 'role.update', 'role.delete'].map((c) =>
        row(c, ScopeType.COMPANY),
      ),
    );
    expect(NoEscalation.canPutInRole(four, ['company.update'])).toBe(false);
  });
});
