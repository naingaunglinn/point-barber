import { describe, expect, it } from 'vitest';

import { LOCALES } from './config';
import { loadMessages } from './messages';

// add-role-permission-matrix task 1.5 — every code of the Part 1 catalogue (API Part 1 §10: company 2,
// branch 4, employee 8, role 5, settings 2) has its label in both languages, as `permission.<module>.<action>`;
// the four menu groups that hold codes today and the five modules have theirs too (design D10 · RM8).
// `employee.documents` comes with add-employee-documents and is not listed here.
const PART1_CODES = [
  'company.view',
  'company.update',
  'branch.view',
  'branch.create',
  'branch.update',
  'branch.delete',
  'employee.view',
  'employee.create',
  'employee.update',
  'employee.delete',
  'employee.rating_update',
  'employee.earnings_update',
  'employee.access_update',
  'employee.branch_assign',
  'role.view',
  'role.create',
  'role.update',
  'role.delete',
  'role.assign',
  'settings.view',
  'settings.update',
] as const;

function textAt(tree: unknown, path: readonly string[]): unknown {
  return path.reduce<unknown>(
    (node, part) =>
      typeof node === 'object' && node !== null
        ? Object.entries(node).find(([k]) => k === part)?.[1]
        : undefined,
    tree,
  );
}

describe.each(LOCALES)('permission labels (%s)', (locale) => {
  const permission = loadMessages(locale).permission;

  it('the 21 Part 1 codes each have a label', () => {
    expect(PART1_CODES).toHaveLength(21);
    for (const code of PART1_CODES) {
      const text = textAt(permission, code.split('.'));
      expect(typeof text, code).toBe('string');
      expect(text, code).not.toBe('');
    }
  });

  it('the five modules and the four groups that hold codes have a label', () => {
    for (const module of ['company', 'branch', 'employee', 'role', 'settings']) {
      expect(typeof textAt(permission, ['module', module]), module).toBe('string');
    }
    for (const group of ['sales', 'customers', 'team', 'settings']) {
      expect(typeof textAt(permission, ['group', group]), group).toBe('string');
    }
  });
});

describe.each(LOCALES)('role keys (%s)', (locale) => {
  const messages = loadMessages(locale);

  it('has the keys of the brief outside the roles namespace', () => {
    for (const path of [
      ['team', 'nav', 'roles'],
      ['employee', 'tab', 'roles'],
      ['status', 'roles', 'INACTIVE'],
      ['error', 'role_in_use'],
      ['error', 'permission_unknown'],
      ['role', 'field', 'nameTaken'],
      ['roles', 'error', 'lastAdminRevoke'],
      ['roles', 'error', 'lastAdminPermissions'],
      ['roles', 'error', 'lastAdminArchive'],
    ]) {
      expect(typeof textAt(messages, path), path.join('.')).toBe('string');
    }
  });
});
