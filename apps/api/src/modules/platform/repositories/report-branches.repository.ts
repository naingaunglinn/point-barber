import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../common/database/prisma.service.js';
import { READ_ROW_CEILING, assertWithinCeiling } from '../../../common/limits.js';

// The branches of the company, read-only (add-reports-sales design D2): a company-scope caller of a report
// reads "every branch", and `ReportResult.scope.branch_ids` lists them. The standing read-only exception of the
// report layer (ADR-015 · CG-ARCH-02) — `platform` writes no branch.
@Injectable()
export class ReportBranchesRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** The ids of every branch that is not archived, in branch-code order (B1, B2, B3). */
  async ids(): Promise<string[]> {
    const rows = await this.prisma.branches.findMany({
      where: { archived_at: null },
      select: { id: true },
      orderBy: { code: 'asc' },
      take: READ_ROW_CEILING + 1,
    });
    return assertWithinCeiling(rows, 'report branches').map((row) => row.id);
  }
}
