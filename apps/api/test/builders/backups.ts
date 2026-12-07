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

export interface BackupRunSpec {
  readonly kind: 1 | 2 | 3 | 4;
  readonly status: 1 | 2 | 3;
  readonly startedAt: string;
  readonly finishedAt?: string;
  readonly sizeBytes?: number;
  readonly location?: string;
  readonly performedBy?: string;
  readonly reason?: string;
}

/**
 * One `backup_runs` row with the members a read scenario names. The CHECKs are met by default: a FAILED run
 * has a message, a RESTORE has its authoriser (U Kyaw Zin) and reason. Returns the id.
 */
export async function insertBackupRun(prisma: PrismaService, spec: BackupRunSpec): Promise<string> {
  const id = crypto.randomUUID();
  await prisma.backup_runs.create({
    data: {
      id,
      kind: spec.kind,
      status: spec.status,
      started_at: new Date(spec.startedAt),
      finished_at: spec.finishedAt === undefined ? null : new Date(spec.finishedAt),
      size_bytes: spec.sizeBytes ?? null,
      location: spec.location ?? null,
      ...(spec.status === 3 ? { error_message: 'scenario failure' } : {}),
      ...(spec.kind === 4
        ? {
            performed_by_user_id: spec.performedBy ?? FIXTURE_IDS.users.E001,
            reason: spec.reason ?? 'scenario restore',
          }
        : {}),
    },
  });
  return id;
}
