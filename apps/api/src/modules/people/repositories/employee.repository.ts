import { Injectable } from '@nestjs/common';
import { EmployeeStatus, ScopeType } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { employeeCodeLockKey } from '../employees/lock-keys.js';

// Employees as the first-admin command creates them (P1-RULE-14 · design D10); the INVITED user they
// point to is written by `auth` (InvitedUsers).
@Injectable()
export class EmployeeRepository {
  /** `pg_advisory_xact_lock(hashtextextended('empcode:<company_id>', 0))`, held to commit (CG-DB-08). */
  async lockEmployeeCodes(tx: Tx, companyId: string): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${employeeCodeLockKey(companyId)}, 0))`;
  }

  /**
   * The highest number after `prefix` over the company's codes that start with it and continue with
   * digits only (design D5 · CG-PERF-02): one aggregate row, never the list of codes. `starts_with` reads
   * the prefix literally (no LIKE wildcards); the CASE keeps the cast away from codes such as `E10A`.
   */
  async highestCodeNumber(tx: Tx, companyId: string, prefix: string): Promise<bigint | null> {
    const rows = await tx.$queryRaw<{ highest: string | null }[]>`
      SELECT max(CASE WHEN substr(employee_code, ${prefix.length + 1}::int) ~ '^[0-9]+$'
                      THEN substr(employee_code, ${prefix.length + 1}::int)::numeric END)::text AS highest
        FROM employees
       WHERE company_id = ${companyId}::uuid AND starts_with(employee_code, ${prefix})`;
    const highest = rows[0]?.highest;
    return highest === null || highest === undefined ? null : BigInt(highest);
  }

  async codeExists(tx: Tx, companyId: string, code: string): Promise<boolean> {
    return (
      (await tx.employees.count({ where: { company_id: companyId, employee_code: code } })) > 0
    );
  }

  /** An ACTIVE employee of the (already written) INVITED user and its company-scope role assignment. */
  async insertInvitedWithRole(
    tx: Tx,
    rows: {
      readonly userId: string;
      readonly employeeId: string;
      readonly assignmentId: string;
      readonly companyId: string;
      readonly roleId: string;
      readonly code: string;
      readonly nameMm: string;
      readonly nameEn: string | null;
    },
    at: Date,
  ): Promise<void> {
    await tx.employees.create({
      data: {
        id: rows.employeeId,
        company_id: rows.companyId,
        user_id: rows.userId,
        employee_code: rows.code,
        name_mm: rows.nameMm,
        name_en: rows.nameEn,
        status: EmployeeStatus.ACTIVE,
        created_at: at,
        updated_at: at,
      },
    });
    await tx.employee_roles.create({
      data: {
        id: rows.assignmentId,
        employee_id: rows.employeeId,
        role_id: rows.roleId,
        scope_type: ScopeType.COMPANY,
        assigned_at: at,
        created_at: at,
        updated_at: at,
      },
    });
  }
}
