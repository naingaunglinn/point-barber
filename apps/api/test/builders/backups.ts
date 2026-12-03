import { ScopeType } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';

import type { PrismaService } from '../../src/common/database/prisma.service.js';
import { type Assignment, assignRole } from '../helpers/roles.js';

// add-backup-restore task 1.2 — the two test roles of the access scenarios: "Backup viewer" (`backup.view`)
// and "Backup restorer" (`backup.restore`), for Ko Zaw (E003) by default, at company scope or at branch
// scope B1. The codes are in the catalogue; the Admin role holds both by the sync. Test data only.

type BackupScope = 'company' | 'B1';

function grant(
  prisma: PrismaService,
  name: string,
  code: string,
  scope: BackupScope,
  employeeId: string,
): Promise<Assignment> {
  return assignRole(prisma, {
    name,
    employeeId,
    codes: [code],
    scope: scope === 'company' ? ScopeType.COMPANY : ScopeType.BRANCHES,
    ...(scope === 'company' ? {} : { branchIds: [FIXTURE_IDS.branches.B1] }),
  });
}

/** The test role "Backup viewer": `backup.view`. */
export function grantBackupViewer(
  prisma: PrismaService,
  scope: BackupScope = 'company',
  employeeId: string = FIXTURE_IDS.employees.E003,
): Promise<Assignment> {
  return grant(prisma, 'Backup viewer', 'backup.view', scope, employeeId);
}

/** The test role "Backup restorer": `backup.restore`. */
export function grantBackupRestorer(
  prisma: PrismaService,
  scope: BackupScope = 'company',
  employeeId: string = FIXTURE_IDS.employees.E003,
): Promise<Assignment> {
  return grant(prisma, 'Backup restorer', 'backup.restore', scope, employeeId);
}
