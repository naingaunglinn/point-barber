import { describe, expect, it } from 'vitest';

import { type PermissionDto, PERMISSION_FALLBACK_GROUP } from '@point/shared';

import { buildMatrix } from './matrix';

// add-role-permission-matrix task 8.1 (tests first — permission display, CG-TEST-03): `buildMatrix` on the matrix test
// catalogue (the 21 codes of API Part 1 §10 plus `employee.documents`) — AD-PERM-07 · ADR-011 #8 · design D9. The input
// is what `GET /v1/permissions` answers; nothing here reads a file.
const code = (
  module: string,
  action: string,
  kind: 'crud' | 'special',
  level: PermissionDto['level'],
): PermissionDto => ({
  code: `${module}.${action}`,
  module,
  action,
  kind,
  level,
  description: null,
});
const crud = (
  module: string,
  level: PermissionDto['level'],
  actions = ['view', 'create', 'update', 'delete'],
) => actions.map((action) => code(module, action, 'crud', level));

const CATALOGUE: readonly PermissionDto[] = [
  ...crud('branch', 'company'),
  ...crud('company', 'company', ['view', 'update']),
  ...crud('employee', 'branch'),
  code('employee', 'rating_update', 'special', 'branch'),
  code('employee', 'earnings_update', 'special', 'branch'),
  code('employee', 'access_update', 'special', 'branch'),
  code('employee', 'branch_assign', 'special', 'branch'),
  code('employee', 'documents', 'special', 'private'),
  ...crud('role', 'company'),
  code('role', 'assign', 'special', 'branch'),
  ...crud('settings', 'company', ['view', 'update']),
];

const rowOf = (module: string) => {
  const row = buildMatrix(CATALOGUE)
    .flatMap((group) => group.rows)
    .find((entry) => entry.module === module);
  if (row === undefined) throw new Error(`no row ${module}`);
  return row;
};

describe('buildMatrix — rows, cells and special actions', () => {
  it('Scenario: Employees has its four CRUD cells and five special codes, employee.documents among them', () => {
    const row = rowOf('employee');
    expect(Object.keys(row.cells)).toStrictEqual(['view', 'create', 'update', 'delete']);
    expect(row.special.map((cell) => cell.code)).toStrictEqual([
      'employee.rating_update',
      'employee.earnings_update',
      'employee.access_update',
      'employee.branch_assign',
      'employee.documents',
    ]);
  });

  it('Scenario: Roles has role.assign as its special code', () => {
    expect(rowOf('role').special.map((cell) => cell.code)).toStrictEqual(['role.assign']);
  });

  it('Scenario: Settings has View and Update only — Create and Delete stay blank', () => {
    const row = rowOf('settings');
    expect(Object.keys(row.cells)).toStrictEqual(['view', 'update']);
    expect(row.cells.create).toBeUndefined();
    expect(row.cells.delete).toBeUndefined();
  });

  it('Scenario: a code outside View / Create / Update / Delete with kind crud is a special action, never lost', () => {
    const odd = [...CATALOGUE, code('role', 'archive_all', 'crud', 'company')];
    const row = buildMatrix(odd)
      .flatMap((group) => group.rows)
      .find((r) => r.module === 'role');
    expect(row?.special.map((cell) => cell.code)).toContain('role.archive_all');
  });
});

describe('buildMatrix — the level tag of a row (AD-PERM-07 · ADR-011 #8)', () => {
  it('Scenario: the tag is the common level of the non-private codes — Branch, Company', () => {
    expect(rowOf('employee').level).toBe('branch');
    expect(rowOf('branch').level).toBe('company');
  });

  it('Scenario: levels that differ give Company + branch, and mixed counts as both', () => {
    expect(rowOf('role').level).toBe('mixed');
    const mixedOnly = buildMatrix([code('booking', 'view', 'crud', 'mixed')]);
    expect(mixedOnly[0]?.rows[0]?.level).toBe('mixed');
  });

  it('Scenario: the private box of employee.documents has its own tag and never changes the row tag', () => {
    const documents = rowOf('employee').special.find((cell) => cell.code === 'employee.documents');
    expect(documents?.level).toBe('private');
    expect(rowOf('employee').level).toBe('branch');
  });

  it('Scenario: a row of private codes only is tagged Private', () => {
    const only = buildMatrix([code('vault', 'documents', 'special', 'private')]);
    expect(only[0]?.rows[0]?.level).toBe('private');
  });
});

describe('buildMatrix — the groups (design D9)', () => {
  it('Scenario: every module sits under its group of PERMISSION_MODULE_GROUPS, groups in menu order', () => {
    const groups = buildMatrix(CATALOGUE).map((group) => [
      group.group,
      group.rows.map((row) => row.module),
    ]);
    expect(groups).toStrictEqual([
      ['team', ['employee', 'role']],
      ['settings', ['branch', 'company', 'settings']],
    ]);
  });

  it('Scenario: a module outside Parts 1 – 8 is shown under the fallback group, not dropped', () => {
    const groups = buildMatrix([...CATALOGUE, code('gadget', 'view', 'crud', 'branch')]);
    const fallback = groups.find((group) => group.group === PERMISSION_FALLBACK_GROUP);
    expect(fallback?.rows.map((row) => row.module)).toContain('gadget');
  });

  it('Scenario: every code of the input is in exactly one box', () => {
    const boxes = buildMatrix(CATALOGUE).flatMap((group) =>
      group.rows.flatMap((row) =>
        [...Object.values(row.cells), ...row.special].map((cell) => cell.code),
      ),
    );
    expect([...boxes].sort()).toStrictEqual(CATALOGUE.map((entry) => entry.code).sort());
  });
});
