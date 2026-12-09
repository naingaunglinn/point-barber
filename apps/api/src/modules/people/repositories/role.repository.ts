import { Injectable } from '@nestjs/common';
import { COMPANY_SCOPE_ASSIGNMENTS_MAX, EmployeeStatus, ScopeType } from '@point/shared';
import { z } from 'zod';

import { PrismaService } from '../../../common/database/prisma.service.js';
import { TransactionScope } from '../../../common/database/transaction-scope.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { companyAdminLockKey } from '../employees/lock-keys.js';
import type { CompanyAssignmentFact } from '../roles/last-admin.js';

// Role assignments (D-ROLE-03 · P1-RULE-12): which roles an employee holds at company scope.
@Injectable()
export class RoleRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** `pg_advisory_xact_lock(hashtextextended('coadmin:<company_id>', 0))`, held to commit (CG-DB-08). */
  async lockCompanyAdmins(tx: Tx, companyId: string): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${companyAdminLockKey(companyId)}, 0))`;
  }

  private db(tx?: Tx) {
    return tx ?? TransactionScope.current()?.tx ?? this.prisma;
  }

  private static readonly roleCodes = {
    roles: {
      select: {
        role_permissions: {
          select: { permissions: { select: { code: true, archived_at: true } } },
        },
      },
    },
  } as const;

  private static codesOf(row: {
    roles: { role_permissions: { permissions: { code: string; archived_at: Date | null } }[] };
  }): string[] {
    return row.roles.role_permissions
      .filter((link) => link.permissions.archived_at === null)
      .map((link) => link.permissions.code);
  }

  /** The codes of each unrevoked company-scope role assignment of one employee. */
  async companyScopeRoleCodes(employeeId: string, tx?: Tx): Promise<string[][]> {
    const rows = await this.db(tx).employee_roles.findMany({
      where: { employee_id: employeeId, scope_type: ScopeType.COMPANY, revoked_at: null },
      select: RoleRepository.roleCodes,
    });
    return rows.map(RoleRepository.codesOf);
  }

  /** The same, for every ACTIVE employee (P1-RULE-14: an active admin exists). */
  async activeEmployeesCompanyScopeRoleCodes(tx: Tx): Promise<string[][]> {
    const rows = await tx.employee_roles.findMany({
      where: {
        scope_type: ScopeType.COMPANY,
        revoked_at: null,
        employees: { status: EmployeeStatus.ACTIVE },
      },
      select: RoleRepository.roleCodes,
    });
    return rows.map(RoleRepository.codesOf);
  }

  /**
   * Every unrevoked company-scope assignment with its employee's status, its role's state and the role's non-archived
   * codes, in one statement bounded by `COMPANY_SCOPE_ASSIGNMENTS_MAX` (the last-admin function, design D4).
   */
  async companyScopeAssignments(tx: Tx): Promise<CompanyAssignmentFact[]> {
    const rows = await tx.$queryRaw<unknown[]>`
      SELECT er.id::text AS assignment_id, er.employee_id::text AS employee_id, e.status::int AS employee_status,
             r.id::text AS role_id, (r.archived_at IS NOT NULL) AS role_archived,
             COALESCE(array_agg(p.code) FILTER (WHERE p.code IS NOT NULL), ARRAY[]::text[]) AS codes
        FROM employee_roles er
        JOIN employees e ON e.id = er.employee_id
        JOIN roles r ON r.id = er.role_id
        LEFT JOIN role_permissions rp ON rp.role_id = r.id
        LEFT JOIN permissions p ON p.id = rp.permission_id AND p.archived_at IS NULL
       WHERE er.scope_type = ${ScopeType.COMPANY} AND er.revoked_at IS NULL
       GROUP BY er.id, e.status, r.id, r.archived_at
       LIMIT ${COMPANY_SCOPE_ASSIGNMENTS_MAX}`;
    return rows.map((row) => factSchema.parse(row));
  }
}

const factSchema = z.object({
  assignment_id: z.string(),
  employee_id: z.string(),
  employee_status: z.number().int(),
  role_id: z.string(),
  role_archived: z.boolean(),
  codes: z.array(z.string()),
});
