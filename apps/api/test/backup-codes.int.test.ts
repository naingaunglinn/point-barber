import { ScopeType } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { grantBackupRestorer, grantBackupViewer } from './builders/backups.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-backup-restore task 1.2 — spec "The codes backup.view and backup.restore exist…" (Part 8 §14 ·
// P8-RULE-01 · ADR-011 · ADR-012): on the fixture company the catalogue sync gives U Kyaw Zin (Admin) both
// codes at company scope and Ma Hnin (Manager) and Ko Aung (Barber) neither; the two test roles are
// assignable to Ko Zaw at company or at B1 scope.
const { employees, branches } = FIXTURE_IDS;
let s: SeededApp;

beforeAll(async () => {
  s = await seededApp(new Date('2026-10-05T10:00:00+06:30'));
});
afterAll(() => s.close());

/** The backup codes an employee holds through an active assignment, with the scope of the assignment. */
async function backupCodes(employeeId: string): Promise<string[]> {
  const assignments = await s.prisma.employee_roles.findMany({
    where: { employee_id: employeeId, revoked_at: null },
    select: {
      scope_type: true,
      roles: {
        select: { role_permissions: { select: { permissions: { select: { code: true } } } } },
      },
    },
    take: 50,
  });
  return assignments
    .flatMap((assignment) =>
      assignment.roles.role_permissions
        .map((link) => link.permissions.code)
        .filter((code) => code.startsWith('backup.'))
        .map((code) => `${code}@${assignment.scope_type}`),
    )
    .sort();
}

describe('add-backup-restore · The codes backup.view and backup.restore exist', () => {
  it('Scenario: U Kyaw Zin holds both at company scope', async () => {
    expect(await backupCodes(employees.E001)).toStrictEqual([
      `backup.restore@${ScopeType.COMPANY}`,
      `backup.view@${ScopeType.COMPANY}`,
    ]);
  });

  it('Scenario: Ma Hnin and Ko Aung hold neither', async () => {
    expect(await backupCodes(employees.E002)).toStrictEqual([]);
    expect(await backupCodes(employees.E004)).toStrictEqual([]);
  });

  it('Scenario: the test roles are assignable to Ko Zaw at company or B1 scope', async () => {
    await grantBackupViewer(s.prisma, 'company');
    const restorer = await grantBackupRestorer(s.prisma, 'B1');
    expect(await backupCodes(employees.E003)).toStrictEqual([
      `backup.restore@${ScopeType.BRANCHES}`,
      `backup.view@${ScopeType.COMPANY}`,
    ]);
    const branchLinks = await s.prisma.employee_role_branches.findMany({
      // only the test role's assignment: Ko Zaw's own Manager assignment is at B1 too (fixture module 030)
      where: { employee_role_id: restorer.assignmentId },
      select: { branch_id: true },
      take: 10,
    });
    expect(branchLinks.map((link) => link.branch_id)).toStrictEqual([branches.B1]);
  });
});
