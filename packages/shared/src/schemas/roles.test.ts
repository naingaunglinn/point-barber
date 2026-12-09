import { describe, expect, it } from 'vitest';
import type { z } from 'zod';

import { PERMISSIONS } from '../permissions/catalogue.js';
import {
  normalizeRoleMembers,
  permissionSchema,
  permissionUnknownError,
  roleAssignSchema,
  roleCreateSchema,
  roleListQuerySchema,
  rolePermissionsSchema,
  roleRevokeSchema,
  roleSchema,
  roleUpdateSchema,
  roleZawgyiFields,
  toPermission,
  toRole,
  toRoleAssignment,
} from './roles.js';

// add-role-permission-matrix tasks 1.2 and 1.3 — limits of design D6 and owners RM4 / RM9 / RM11; the
// scenarios of the access spec "A role is created…", "A permission set holds only existing, active and
// distinct codes…", "The scope of an assignment is well-formed" (P1.RL.02 / 04 / 05 · P1.EMP.11 / 11b).

type Issue = { readonly code: string; readonly path: readonly PropertyKey[]; [k: string]: unknown };

function issuesOf(schema: z.ZodType, value: unknown): Issue[] {
  const result = schema.safeParse(value);
  if (result.success)
    throw new Error(`expected a failure for ${JSON.stringify(value).slice(0, 80)}`);
  return result.error.issues.map((issue) => ({ ...issue }));
}

const CASHIER = { name_mm: 'ငွေကိုင်', name_en: 'Cashier', permission_codes: ['employee.view'] };
const create = (members: Record<string, unknown>) => ({ ...CASHIER, ...members });
const ZAWGYI =
  '\u1021\u1019\u103d\u1010\u1039 \u1043\u104a \u1005\u1019\u1039\u1038\u101e\u1015\u1039\u101c\u1019\u1039\u1038';
const B1 = '0199a3f2-0000-7000-8001-000000000001';
const B3 = '0199a3f2-0000-7000-8001-000000000003';
const ROLE = '0199a3f2-0000-7000-8003-000000000002';
/** `count` distinct codes spelled like the catalogue's (letters and `_` only, so no digits). */
const letters = (n: number): string => {
  let rest = n;
  let out = '';
  do {
    out = String.fromCharCode(97 + (rest % 26)) + out;
    rest = Math.floor(rest / 26) - 1;
  } while (rest >= 0);
  return out;
};
const codes = (count: number) =>
  Array.from({ length: count }, (_, i) => `module_${letters(i)}.view`);
const uuids = (count: number) =>
  Array.from(
    { length: count },
    (_, i) => `0199a3f2-0000-7000-8001-${String(i + 1).padStart(12, '0')}`,
  );

describe('roleCreateSchema', () => {
  it('Scenario: The admin creates Cashier / An empty set is valid', () => {
    expect(roleCreateSchema.parse(CASHIER)).toStrictEqual(CASHIER);
    const empty = roleCreateSchema.parse({ name_mm: 'ဧည့်ကြိုသူ', permission_codes: [] });
    expect(empty.permission_codes).toStrictEqual([]);
    expect(empty.name_en).toBeUndefined();
  });

  it('Scenario: Name length at the limit and one past it (100 / 101)', () => {
    expect(roleCreateSchema.safeParse(create({ name_mm: 'က'.repeat(100) })).success).toBe(true);
    expect(roleCreateSchema.safeParse(create({ name_en: 'a'.repeat(100) })).success).toBe(true);
    expect(issuesOf(roleCreateSchema, create({ name_mm: 'က'.repeat(101) }))).toMatchObject([
      { code: 'too_big', path: ['name_mm'], maximum: 100 },
    ]);
    expect(issuesOf(roleCreateSchema, create({ name_en: 'a'.repeat(101) }))).toMatchObject([
      { code: 'too_big', path: ['name_en'], maximum: 100 },
    ]);
  });

  it('Scenario: A blank name is refused (trimmed, then too_small)', () => {
    expect(issuesOf(roleCreateSchema, create({ name_mm: '   ' }))).toMatchObject([
      { code: 'too_small', path: ['name_mm'], minimum: 1 },
    ]);
    expect(roleCreateSchema.parse(create({ name_mm: '  မန်နေဂျာ  ' })).name_mm).toBe('မန်နေဂျာ');
  });

  it('Scenario: Description length at the limit and one past it (1,000 / 1,001)', () => {
    for (const member of ['description_mm', 'description_en']) {
      expect(roleCreateSchema.safeParse(create({ [member]: 'a'.repeat(1000) })).success).toBe(true);
      expect(issuesOf(roleCreateSchema, create({ [member]: 'a'.repeat(1001) }))).toMatchObject([
        { code: 'too_big', path: [member], maximum: 1000 },
      ]);
    }
  });

  it('the name is required and never null; the set is required', () => {
    expect(issuesOf(roleCreateSchema, create({ name_mm: null }))).toMatchObject([
      { code: 'invalid_type', path: ['name_mm'] },
    ]);
    expect(issuesOf(roleCreateSchema, { name_mm: 'x' })).toMatchObject([
      { code: 'invalid_type', path: ['permission_codes'] },
    ]);
  });

  it('Scenario: Bounds of the array (500 / 501) and a repeated code', () => {
    expect(roleCreateSchema.safeParse(create({ permission_codes: codes(500) })).success).toBe(true);
    expect(issuesOf(roleCreateSchema, create({ permission_codes: codes(501) }))).toMatchObject([
      { code: 'too_big', path: ['permission_codes'], maximum: 500 },
    ]);
    expect(
      issuesOf(roleCreateSchema, create({ permission_codes: ['employee.view', 'employee.view'] })),
    ).toMatchObject([{ code: 'invalid_value', path: ['permission_codes'] }]);
  });

  it('a code that is not spelled like a catalogue code is invalid_format; one of 200 characters passes the length', () => {
    expect(
      issuesOf(roleCreateSchema, create({ permission_codes: ['Employee View'] })),
    ).toMatchObject([{ code: 'invalid_format', path: ['permission_codes', 0] }]);
    expect(
      issuesOf(roleCreateSchema, create({ permission_codes: [`${'a'.repeat(200)}.view`] })),
    ).toMatchObject([{ code: 'too_big', path: ['permission_codes', 0], maximum: 200 }]);
  });
});

describe('roleUpdateSchema (P1.RL.04)', () => {
  it('takes one member, the nulls of the optional texts, and an empty body', () => {
    expect(roleUpdateSchema.parse({ name_en: 'Floor lead' })).toStrictEqual({
      name_en: 'Floor lead',
    });
    expect(roleUpdateSchema.parse({ description_mm: null, description_en: null })).toStrictEqual({
      description_mm: null,
      description_en: null,
    });
    expect(roleUpdateSchema.parse({})).toStrictEqual({});
  });

  it('Scenario: name_mm cannot be null; a permission member is stripped', () => {
    expect(issuesOf(roleUpdateSchema, { name_mm: null })).toMatchObject([
      { code: 'invalid_type', path: ['name_mm'] },
    ]);
    expect(roleUpdateSchema.parse({ name_en: 'x', permission_codes: ['role.view'] })).toStrictEqual(
      {
        name_en: 'x',
      },
    );
  });

  it('keeps the limits of the create', () => {
    expect(issuesOf(roleUpdateSchema, { name_mm: 'a'.repeat(101) })).toMatchObject([
      { code: 'too_big', maximum: 100 },
    ]);
    expect(issuesOf(roleUpdateSchema, { description_en: 'a'.repeat(1001) })).toMatchObject([
      { code: 'too_big', maximum: 1000 },
    ]);
  });
});

describe('rolePermissionsSchema (P1.RL.05)', () => {
  it('takes an empty set, 500 codes and refuses 501, a repeat and a missing member', () => {
    expect(rolePermissionsSchema.parse({ permission_codes: [] })).toStrictEqual({
      permission_codes: [],
    });
    expect(rolePermissionsSchema.safeParse({ permission_codes: codes(500) }).success).toBe(true);
    expect(issuesOf(rolePermissionsSchema, { permission_codes: codes(501) })).toMatchObject([
      { code: 'too_big', maximum: 500 },
    ]);
    expect(
      issuesOf(rolePermissionsSchema, { permission_codes: ['role.view', 'role.view'] }),
    ).toMatchObject([{ code: 'invalid_value', path: ['permission_codes'] }]);
    expect(issuesOf(rolePermissionsSchema, {})).toMatchObject([
      { code: 'invalid_type', path: ['permission_codes'] },
    ]);
  });
});

describe('roleAssignSchema (P1.EMP.11 · F-P1-02 · RM4 · RM11)', () => {
  it('Scenario: Barber at B3, and the whole company', () => {
    expect(
      roleAssignSchema.parse({ role_id: ROLE, scope_type: 2, branch_ids: [B3] }),
    ).toStrictEqual({
      role_id: ROLE,
      scope_type: 2,
      branch_ids: [B3],
    });
    expect(roleAssignSchema.safeParse({ role_id: ROLE, scope_type: 1 }).success).toBe(true);
  });

  it('Scenario: Branch scope with no branch is too_small, whether the list is absent or empty', () => {
    const expected = [{ code: 'too_small', path: ['branch_ids'], minimum: 1 }];
    expect(issuesOf(roleAssignSchema, { role_id: ROLE, scope_type: 2 })).toMatchObject(expected);
    expect(
      issuesOf(roleAssignSchema, { role_id: ROLE, scope_type: 2, branch_ids: [] }),
    ).toMatchObject(expected);
  });

  it('Scenario: Company scope with branches is invalid_value on branch_ids (RM11), an empty list too', () => {
    for (const branchIds of [[B1], []]) {
      expect(
        issuesOf(roleAssignSchema, { role_id: ROLE, scope_type: 1, branch_ids: branchIds }),
      ).toMatchObject([{ code: 'invalid_value', path: ['branch_ids'] }]);
    }
  });

  it('Scenario: The same branch twice, and the 20 / 21 limit', () => {
    // The same id twice is accepted here and stored once by the service (spec access RM4).
    expect(
      roleAssignSchema.safeParse({ role_id: ROLE, scope_type: 2, branch_ids: [B1, B1] }).success,
    ).toBe(true);
    expect(
      roleAssignSchema.safeParse({ role_id: ROLE, scope_type: 2, branch_ids: uuids(20) }).success,
    ).toBe(true);
    expect(
      issuesOf(roleAssignSchema, { role_id: ROLE, scope_type: 2, branch_ids: uuids(21) }),
    ).toMatchObject([{ code: 'too_big', path: ['branch_ids'], maximum: 20 }]);
  });

  it('Scenario: An unknown scope type, a missing role and a role that is no uuid', () => {
    expect(issuesOf(roleAssignSchema, { role_id: ROLE, scope_type: 3 })).toMatchObject([
      { code: 'invalid_value', path: ['scope_type'] },
    ]);
    expect(issuesOf(roleAssignSchema, { scope_type: 1 })).toMatchObject([
      { code: 'invalid_type', path: ['role_id'] },
    ]);
    expect(issuesOf(roleAssignSchema, { role_id: 'barber', scope_type: 1 })).toMatchObject([
      { code: 'invalid_format', path: ['role_id'] },
    ]);
  });
});

describe('roleRevokeSchema and roleListQuerySchema', () => {
  it('Scenario: Reason length 500 / 501; the reason is optional and trimmed', () => {
    expect(roleRevokeSchema.parse({})).toStrictEqual({});
    expect(roleRevokeSchema.parse({ reason: '  moved to B1 ' })).toStrictEqual({
      reason: 'moved to B1',
    });
    expect(roleRevokeSchema.safeParse({ reason: 'a'.repeat(500) }).success).toBe(true);
    expect(issuesOf(roleRevokeSchema, { reason: 'a'.repeat(501) })).toMatchObject([
      { code: 'too_big', path: ['reason'], maximum: 500 },
    ]);
  });

  it('include_archived is true or false and defaults to false', () => {
    expect(roleListQuerySchema.parse({})).toStrictEqual({ include_archived: false });
    expect(roleListQuerySchema.parse({ include_archived: 'true' })).toStrictEqual({
      include_archived: true,
    });
    expect(roleListQuerySchema.parse({ include_archived: 'false' })).toStrictEqual({
      include_archived: false,
    });
    expect(roleListQuerySchema.safeParse({ include_archived: 'yes' }).success).toBe(false);
  });
});

describe('normalizeRoleMembers and roleZawgyiFields (RM9)', () => {
  it('a blank optional text is NULL; an absent member stays absent; name_mm is kept', () => {
    expect(
      normalizeRoleMembers({
        name_mm: 'ငွေကိုင်',
        name_en: '',
        description_mm: '',
        description_en: 'x',
      }),
    ).toStrictEqual({
      name_mm: 'ငွေကိုင်',
      name_en: null,
      description_mm: null,
      description_en: 'x',
    });
    expect(normalizeRoleMembers({ description_en: '' })).toStrictEqual({ description_en: null });
    expect(normalizeRoleMembers({})).toStrictEqual({});
    expect(normalizeRoleMembers({ name_en: null })).toStrictEqual({ name_en: null });
  });

  it('Scenario: A Zawgyi name is refused as zawgyi_text on its member; Unicode passes', () => {
    // "No. 3, Example Road" typed in Zawgyi encoding (as the branch scenario), and Unicode names.
    expect(roleZawgyiFields({ name_mm: ZAWGYI })).toStrictEqual([
      { field: 'name_mm', code: 'zawgyi_text' },
    ]);
    expect(
      roleZawgyiFields({ name_mm: 'မန်နေဂျာ', description_mm: 'ဆိုင်ကြီးကြပ်' }),
    ).toStrictEqual([]);
    expect(roleZawgyiFields({ name_en: 'Cashier', description_en: null })).toStrictEqual([]);
  });

  it('permission_unknown carries params.codes', () => {
    expect(permissionUnknownError(['payroll.fly'])).toStrictEqual({
      field: 'permission_codes',
      code: 'permission_unknown',
      params: { codes: ['payroll.fly'] },
    });
  });
});

const MANAGER = {
  id: ROLE,
  name_mm: 'မန်နေဂျာ',
  name_en: 'Manager',
  description_mm: null,
  description_en: null,
  status: 1,
  permission_codes: ['branch.view', 'employee.view'],
  active_assignments: 2,
  archived_at: null,
  updated_at: '2026-10-05T09:30:00+06:30',
} as const;

describe('Role, Permission and RoleAssignment mappers (task 1.3 · API-DATA-10 · D7)', () => {
  it('Role: the strict schema takes the Manager, status 0 and 1 only', () => {
    expect(roleSchema.parse(MANAGER)).toStrictEqual(MANAGER);
    expect(
      roleSchema.safeParse({ ...MANAGER, status: 0, archived_at: '2026-10-05T09:30:00+06:30' })
        .success,
    ).toBe(true);
    expect(roleSchema.safeParse({ ...MANAGER, status: 2 }).success).toBe(false);
    expect(roleSchema.safeParse({ ...MANAGER, company_id: ROLE }).success).toBe(false);
  });

  it('Role: a member added to the mapper input never appears', () => {
    const extra = { company_id: B1, created_at: '2026-10-01T00:00:00+06:30' };
    const view = toRole({ ...MANAGER, permission_codes: [...MANAGER.permission_codes], ...extra });
    expect(Object.keys(view).sort()).toStrictEqual(Object.keys(MANAGER).sort());
    expect(view).not.toHaveProperty('company_id');
  });

  it('Permission: kind and level are the catalogue values; a member added never appears', () => {
    const first = PERMISSIONS.find((entry) => entry.code === 'role.assign');
    expect(first).toBeDefined();
    const item = {
      code: 'role.assign',
      module: 'role',
      action: 'assign',
      kind: 'special',
      level: 'branch',
      description: 'role · assign — P1.EMP.11',
    } as const;
    expect(permissionSchema.parse(item)).toStrictEqual(item);
    expect(permissionSchema.safeParse({ ...item, level: 'global' }).success).toBe(false);
    expect(permissionSchema.safeParse({ ...item, kind: 'manage' }).success).toBe(false);
    const view = toPermission({
      ...item,
      archived_at: null,
      label_key: 'permission.role.assign',
    } as typeof item);
    expect(Object.keys(view).sort()).toStrictEqual(Object.keys(item).sort());
  });

  it('RoleAssignment: a member added never appears', () => {
    const assignment = {
      id: B3,
      role: { id: ROLE, name_mm: 'ဘာဘာ', name_en: 'Barber' },
      scope_type: 2,
      branch_ids: [B3],
      assigned_at: '2026-10-05T09:00:00+06:30',
      revoked_at: null,
    } as const;
    const extra = { employee_id: B1 };
    const role = { ...assignment.role, status: 1 };
    const view = toRoleAssignment({
      ...assignment,
      branch_ids: [...assignment.branch_ids],
      ...extra,
      role,
    });
    expect(view).toStrictEqual(assignment);
  });
});
