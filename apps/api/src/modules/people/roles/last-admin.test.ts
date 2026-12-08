import { EmployeeStatus } from '@point/shared';
import { describe, expect, it } from 'vitest';

import {
  type CompanyAssignmentFact,
  ROLE_CODES,
  companyAdmins,
  wouldLeaveNone,
} from './last-admin.js';

// add-role-permission-matrix tasks 4.1 and 4.2 — the in-memory table of `wouldLeaveNone` (P1-RULE-12 · P1-RULE-14 ·
// design D4 · reading 5): the kinds status, revoke, permissions and archive against the only admin, a second ACTIVE admin,
// a second admin whose user is INVITED (the user's status is not read, so it is the same row), a RESIGNED one, a second
// qualifying assignment of the same person, a role of the same shape under another name, and no admin before.
const ALL = [...ROLE_CODES, 'branch.view'];
let next = 0;
const fact = (
  employee: string,
  role: string,
  more: Partial<CompanyAssignmentFact> = {},
): CompanyAssignmentFact => ({
  assignment_id: `a${(next += 1)}`,
  employee_id: employee,
  employee_status: EmployeeStatus.ACTIVE,
  role_id: role,
  role_archived: false,
  codes: ALL,
  ...more,
});
const COPY = { codes: ALL };
const BARBER = { codes: ['branch.view'] };

describe('add-role-permission-matrix · companyAdmins', () => {
  it('an ACTIVE holder of a role with the five codes, unarchived, is an admin', () => {
    expect([...companyAdmins([fact('zin', 'admin')])]).toStrictEqual(['zin']);
  });

  it('four of the five codes, an archived role and a non-ACTIVE employee are not', () => {
    const four = fact('a', 'r1', { codes: ROLE_CODES.slice(0, 4) });
    const archived = fact('b', 'r2', { role_archived: true });
    const resigned = fact('c', 'r3', { employee_status: EmployeeStatus.RESIGNED });
    expect(companyAdmins([four, archived, resigned]).size).toBe(0);
  });
});

describe('add-role-permission-matrix · wouldLeaveNone (4.1: status and revoke)', () => {
  it.each([
    [
      'the only admin goes INACTIVE',
      [fact('zin', 'admin')],
      { kind: 'status', employeeId: 'zin' },
      true,
    ],
    [
      'the only admin goes, a second ACTIVE admin stays',
      [fact('zin', 'admin'), fact('zaw', 'admin')],
      { kind: 'status', employeeId: 'zin' },
      false,
    ],
    [
      'the second admin is RESIGNED, so the first is the last',
      [fact('zin', 'admin'), fact('zaw', 'admin', { employee_status: EmployeeStatus.RESIGNED })],
      { kind: 'status', employeeId: 'zin' },
      true,
    ],
    [
      'a manager (no five codes) goes',
      [fact('zin', 'admin'), fact('hnin', 'manager', BARBER)],
      { kind: 'status', employeeId: 'hnin' },
      false,
    ],
    [
      'no admin before: nothing is refused',
      [fact('hnin', 'manager', BARBER)],
      { kind: 'status', employeeId: 'hnin' },
      false,
    ],
  ] as const)('%s', (_name, facts, change, expected) => {
    expect(wouldLeaveNone(facts, change)).toBe(expected);
  });

  it('revoke: the only qualifying assignment is refused', () => {
    const only = fact('zin', 'admin');
    expect(wouldLeaveNone([only], { kind: 'revoke', assignmentId: only.assignment_id })).toBe(true);
  });

  it('revoke: a second qualifying assignment of the same person passes', () => {
    const one = fact('zin', 'admin');
    const two = fact('zin', 'copy', COPY);
    expect(wouldLeaveNone([one, two], { kind: 'revoke', assignmentId: one.assignment_id })).toBe(
      false,
    );
  });

  it('revoke: another person with an admin-shaped role passes; another role of the last admin is not a second admin', () => {
    const one = fact('zin', 'admin');
    expect(
      wouldLeaveNone([one, fact('zaw', 'copy', COPY)], {
        kind: 'revoke',
        assignmentId: one.assignment_id,
      }),
    ).toBe(false);
    const barber = fact('zin', 'barber', BARBER);
    expect(wouldLeaveNone([one, barber], { kind: 'revoke', assignmentId: one.assignment_id })).toBe(
      true,
    );
  });
});

describe('add-role-permission-matrix · wouldLeaveNone (4.2: permissions and archive)', () => {
  const without = (code: string) => ALL.filter((one) => one !== code);

  it.each(ROLE_CODES)('removing %s from the only admin role is refused', (code) => {
    expect(
      wouldLeaveNone([fact('zin', 'admin')], {
        kind: 'permissions',
        roleId: 'admin',
        codes: without(code),
      }),
    ).toBe(true);
  });

  it('removing branch.view, or adding a code, leaves the admin', () => {
    const facts = [fact('zin', 'admin')];
    expect(wouldLeaveNone(facts, { kind: 'permissions', roleId: 'admin', codes: ROLE_CODES })).toBe(
      false,
    );
    expect(
      wouldLeaveNone(facts, {
        kind: 'permissions',
        roleId: 'admin',
        codes: [...ALL, 'stock.view'],
      }),
    ).toBe(false);
  });

  it('a second admin through another role keeps the first removal passing', () => {
    const facts = [fact('zin', 'admin'), fact('zaw', 'copy', COPY)];
    expect(
      wouldLeaveNone(facts, {
        kind: 'permissions',
        roleId: 'admin',
        codes: without('role.assign'),
      }),
    ).toBe(false);
  });

  it('a second admin who holds the same role: emptying it takes both', () => {
    const facts = [fact('zin', 'admin'), fact('zaw', 'admin')];
    expect(wouldLeaveNone(facts, { kind: 'permissions', roleId: 'admin', codes: [] })).toBe(true);
    expect(wouldLeaveNone(facts, { kind: 'archive', roleId: 'admin' })).toBe(true);
  });

  it('archive: the only admin role is refused, an unused admin-shaped role is not, an Admin copy beside another admin passes', () => {
    expect(wouldLeaveNone([fact('zin', 'admin')], { kind: 'archive', roleId: 'admin' })).toBe(true);
    expect(wouldLeaveNone([fact('zin', 'admin')], { kind: 'archive', roleId: 'unused' })).toBe(
      false,
    );
    expect(
      wouldLeaveNone([fact('zin', 'admin'), fact('zaw', 'copy', COPY)], {
        kind: 'archive',
        roleId: 'copy',
      }),
    ).toBe(false);
  });

  it('an archived admin-shaped role is not an admin before the change either', () => {
    const facts = [fact('zin', 'old', { role_archived: true })];
    expect(wouldLeaveNone(facts, { kind: 'archive', roleId: 'old' })).toBe(false);
  });
});
