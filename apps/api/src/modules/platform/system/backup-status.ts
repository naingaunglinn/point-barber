import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../common/database/prisma.service.js';

// The last success and failure of the three backup kinds (add-jobs-panel design D3 · D-DAT-03 ·
// P8-RULE-09). `backup_runs.kind`: 1 DAILY, 2 WEEKLY, 3 RESTORE_TEST (4 RESTORE is outside the filter);
// `status`: 2 SUCCESS, 3 FAILED (1 RUNNING matches neither).
export type BackupKind = 'daily' | 'weekly' | 'restore_test';

export interface BackupSummary {
  readonly kind: BackupKind;
  readonly last_success_at: Date | null;
  readonly last_failure_at: Date | null;
}

const KINDS: readonly { readonly code: number; readonly kind: BackupKind }[] = [
  { code: 1, kind: 'daily' },
  { code: 2, kind: 'weekly' },
  { code: 3, kind: 'restore_test' },
];

@Injectable()
export class BackupStatus {
  constructor(private readonly prisma: PrismaService) {}

  /** Always the three kinds, in the order daily, weekly, restore_test. */
  async summary(): Promise<BackupSummary[]> {
    const rows = await this.prisma.$queryRaw<
      { kind: number; last_success: Date | null; last_failure: Date | null }[]
    >`
      SELECT kind,
             max(finished_at) FILTER (WHERE status = 2) AS last_success,
             max(finished_at) FILTER (WHERE status = 3) AS last_failure
      FROM backup_runs WHERE kind IN (1, 2, 3) GROUP BY kind`;
    return KINDS.map(({ code, kind }) => {
      const row = rows.find((candidate) => candidate.kind === code);
      return {
        kind,
        last_success_at: row?.last_success ?? null,
        last_failure_at: row?.last_failure ?? null,
      };
    });
  }
}
