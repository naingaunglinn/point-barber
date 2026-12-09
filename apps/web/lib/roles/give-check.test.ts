import { describe, expect, it } from 'vitest';

import { ScopeType } from '@point/shared';

import { SUMMARIES } from '../../test/branch-fixtures';
import { ASSIGN_PEOPLE, PICKED, PICKER_ROLES } from '../../test/fixtures/role-assignments';
import { canRevokeAssignment, givableScope, isCompanyAdmin, isGivable } from './give-check';

// add-role-permission-matrix task 9.6 / 9.7 — the client's copy of the no-escalation union check (spec "The
// assignment dialog offers only what the caller may give" · AD-PERM-02 · AD-PERM-04 · P1-RULE-12 · D3): a table
// of callers against roles. The API check stays and decides; this only shapes the pickers.
const ALL = [SUMMARIES.B1, SUMMARIES.B2, SUMMARIES.B3];
const scopeOf = (person: keyof typeof ASSIGN_PEOPLE, role: keyof typeof PICKED) =>
  givableScope(ASSIGN_PEOPLE[person].grants, PICKED[role].permission_codes, ALL);
const idsOf = (...branches: (typeof ALL)[number][]) => branches.map(({ id }) => id);

describe('add-role-permission-matrix · the union check of the assignment dialog', () => {
  it('Scenario: the company admin gives every role at company scope and at every branch', () => {
    expect(isCompanyAdmin(ASSIGN_PEOPLE.kyawZin.grants)).toBe(true);
    for (const role of PICKER_ROLES) {
      const scope = givableScope(ASSIGN_PEOPLE.kyawZin.grants, role.permission_codes, ALL);
      expect(scope).toStrictEqual({ company: true, branchIds: idsOf(...ALL) });
    }
  });

  it('Scenario: Ma Hnin (Manager at B3) gives Manager and "Team viewer" at B3, never Admin or "Company editor"', () => {
    expect(isCompanyAdmin(ASSIGN_PEOPLE.hnin.grants)).toBe(false);
    expect(scopeOf('hnin', 'manager')).toStrictEqual({
      company: false,
      branchIds: idsOf(SUMMARIES.B3),
    });
    expect(scopeOf('hnin', 'teamViewer')).toStrictEqual({
      company: false,
      branchIds: idsOf(SUMMARIES.B3),
    });
    expect(isGivable(scopeOf('hnin', 'admin'))).toBe(false);
    expect(isGivable(scopeOf('hnin', 'companyEditor'))).toBe(false);
  });

  it('Scenario: a role with no code is given wherever role.assign reaches (Barber)', () => {
    expect(scopeOf('hnin', 'barber')).toStrictEqual({
      company: false,
      branchIds: idsOf(SUMMARIES.B3),
    });
  });

  it('Scenario: "Assigner" — role.assign at B1 and B3 but the codes at B3 only: B3 and not B1', () => {
    expect(scopeOf('assigner', 'teamViewer')).toStrictEqual({
      company: false,
      branchIds: idsOf(SUMMARIES.B3),
    });
    // a role of codes she holds nowhere is not offered at all
    expect(isGivable(scopeOf('assigner', 'manager'))).toBe(false);
  });

  it('Scenario: a caller with no role.assign gives nothing', () => {
    expect(isGivable(scopeOf('aung', 'barber'))).toBe(false);
    expect(isGivable(scopeOf('aung', 'teamViewer'))).toBe(false);
  });

  it('Scenario: a branch-scope grant of a private code reaches nothing (ADR-012 A1-1)', () => {
    const grants = [
      ...ASSIGN_PEOPLE.hnin.grants,
      { code: 'employee.documents', scope_type: ScopeType.BRANCHES, branch_ids: [SUMMARIES.B3.id] },
    ];
    expect(givableScope(grants, ['employee.documents'], ALL)).toStrictEqual({
      company: false,
      branchIds: [],
    });
    const atCompany = [
      ...ASSIGN_PEOPLE.hnin.grants,
      { code: 'employee.documents', scope_type: ScopeType.COMPANY, branch_ids: [] },
    ];
    expect(givableScope(atCompany, ['employee.documents'], ALL).branchIds).toStrictEqual(
      idsOf(SUMMARIES.B3),
    );
  });

  it('Scenario: the whole company needs role.assign and every code at company scope', () => {
    const grants = [
      { code: 'role.assign', scope_type: ScopeType.COMPANY, branch_ids: [] },
      { code: 'employee.view', scope_type: ScopeType.COMPANY, branch_ids: [] },
      { code: 'branch.view', scope_type: ScopeType.BRANCHES, branch_ids: [SUMMARIES.B3.id] },
    ];
    expect(givableScope(grants, ['employee.view'], ALL).company).toBe(true);
    expect(givableScope(grants, ['employee.view', 'branch.view'], ALL).company).toBe(false);
  });
});

describe('add-role-permission-matrix · who may revoke an assignment (9.1)', () => {
  const company = { scope_type: ScopeType.COMPANY, branch_ids: [] };
  const atB3 = { scope_type: ScopeType.BRANCHES, branch_ids: [SUMMARIES.B3.id] };
  const atB1B3 = {
    scope_type: ScopeType.BRANCHES,
    branch_ids: [SUMMARIES.B1.id, SUMMARIES.B3.id],
  };

  it('Scenario: Ma Hnin revokes a B3 assignment, not a company one nor one that also names B1', () => {
    const { grants } = ASSIGN_PEOPLE.hnin;
    expect(canRevokeAssignment(grants, atB3)).toBe(true);
    expect(canRevokeAssignment(grants, company)).toBe(false);
    expect(canRevokeAssignment(grants, atB1B3)).toBe(false);
  });

  it('Scenario: the admin revokes any of them', () => {
    const { grants } = ASSIGN_PEOPLE.kyawZin;
    for (const assignment of [atB3, company, atB1B3]) {
      expect(canRevokeAssignment(grants, assignment)).toBe(true);
    }
  });

  it('a caller without role.assign revokes nothing', () => {
    expect(canRevokeAssignment(ASSIGN_PEOPLE.aung.grants, atB3)).toBe(false);
  });
});
