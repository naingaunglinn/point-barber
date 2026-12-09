import { Injectable } from '@nestjs/common';
import { type RoleAssignmentView, ScopeType, toMmtIso } from '@point/shared';
import { z } from 'zod';

import { PrismaService } from '../../../common/database/prisma.service.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { Prisma } from '../../../generated/prisma/client.js';

// The reads and locks of the role routes of an employee (P1.EMP.10 / 11 / 11b · add-role-permission-matrix design D5 steps
// 5 – 6): the `employee_roles` and `employee_role_branches` rows the `people` module owns, in the caller's transaction.

const BOUND = 1_000;
const viewRow = z.object({
  id: z.string(),
  employee_id: z.string(),
  role_id: z.string(),
  name_mm: z.string(),
  name_en: z.string().nullable(),
  scope_type: z.number().int(),
  assigned_at: z.date(),
  revoked_at: z.date().nullable(),
  branch_ids: z.array(z.string()),
});
type ViewRow = z.infer<typeof viewRow>;

export const toAssignmentView = (row: ViewRow): RoleAssignmentView => ({
  id: row.id,
  role: { id: row.role_id, name_mm: row.name_mm, name_en: row.name_en },
  scope_type: row.scope_type as RoleAssignmentView['scope_type'],
  branch_ids: [...row.branch_ids].sort(),
  assigned_at: toMmtIso(row.assigned_at),
  revoked_at: row.revoked_at === null ? null : toMmtIso(row.revoked_at),
});

@Injectable()
export class RoleAssignmentRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Every assignment of the employee, unrevoked and revoked, newest first (`assigned_at DESC, id`; RM7). One statement. */
  async listOf(tx: Tx, employeeId: string): Promise<RoleAssignmentView[]> {
    const rows = await tx.$queryRaw<unknown[]>`${this.select()}
      WHERE er.employee_id = ${employeeId}::uuid
      GROUP BY er.id, r.id
      ORDER BY er.assigned_at DESC, er.id
      LIMIT ${BOUND}`;
    return rows.map((row) => toAssignmentView(viewRow.parse(row)));
  }

  /** One assignment of the employee as the wire shows it; null when the pair does not match. */
  async viewOf(
    tx: Tx,
    employeeId: string,
    assignmentId: string,
  ): Promise<RoleAssignmentView | null> {
    const rows = await tx.$queryRaw<unknown[]>`${this.select()}
      WHERE er.id = ${assignmentId}::uuid AND er.employee_id = ${employeeId}::uuid
      GROUP BY er.id, r.id`;
    const [row] = rows;
    return row === undefined ? null : toAssignmentView(viewRow.parse(row));
  }

  /** The assignment's employee and branches for the access guard of the revoke route (null: no such assignment). */
  async targetOf(
    assignmentId: string,
  ): Promise<{ employee_id: string; branch_ids: string[] } | null> {
    const rows = await this.prisma.$queryRaw<unknown[]>`${this.select()}
      WHERE er.id = ${assignmentId}::uuid GROUP BY er.id, r.id`;
    const [row] = rows;
    if (row === undefined) return null;
    const parsed = viewRow.parse(row);
    return {
      employee_id: parsed.employee_id,
      branch_ids: parsed.scope_type === ScopeType.COMPANY ? [] : parsed.branch_ids,
    };
  }

  /** The role row `FOR SHARE` while it is not archived (an archive takes the row `FOR UPDATE`: assign and archive cannot cross). */
  async shareLockActiveRole(tx: Tx, roleId: string): Promise<boolean> {
    const rows = await tx.$queryRaw<unknown[]>`
      SELECT id FROM roles WHERE id = ${roleId}::uuid AND archived_at IS NULL FOR SHARE`;
    return rows.length === 1;
  }

  /** The employee row `FOR UPDATE`: the user of the employee, or null when there is none. */
  async lockEmployee(tx: Tx, employeeId: string): Promise<string | null> {
    const rows = await tx.$queryRaw<{ user_id: string }[]>`
      SELECT user_id FROM employees WHERE id = ${employeeId}::uuid FOR UPDATE`;
    return rows[0]?.user_id ?? null;
  }

  /** How many of `branchIds` exist (a deactivated branch counts: reading 9). */
  async countBranches(tx: Tx, branchIds: readonly string[]): Promise<number> {
    return tx.branches.count({ where: { id: { in: [...branchIds] } } });
  }

  /** The assignment row `FOR UPDATE` when it belongs to the employee. */
  async lockAssignment(
    tx: Tx,
    employeeId: string,
    assignmentId: string,
  ): Promise<{ id: string; revoked_at: Date | null } | null> {
    const rows = await tx.$queryRaw<{ id: string; revoked_at: Date | null }[]>`
      SELECT id::text AS id, revoked_at FROM employee_roles
       WHERE id = ${assignmentId}::uuid AND employee_id = ${employeeId}::uuid FOR UPDATE`;
    return rows[0] ?? null;
  }

  async markRevoked(tx: Tx, assignmentId: string, at: Date): Promise<void> {
    await tx.employee_roles.update({
      where: { id: assignmentId },
      data: { revoked_at: at, updated_at: at },
    });
  }

  private select(): Prisma.Sql {
    return Prisma.sql`
      SELECT er.id::text AS id, er.employee_id::text AS employee_id, r.id::text AS role_id, r.name_mm, r.name_en,
             er.scope_type::int AS scope_type, er.assigned_at, er.revoked_at,
             COALESCE(array_agg(erb.branch_id::text) FILTER (WHERE erb.branch_id IS NOT NULL), ARRAY[]::text[]) AS branch_ids
        FROM employee_roles er
        JOIN roles r ON r.id = er.role_id
        LEFT JOIN employee_role_branches erb ON erb.employee_role_id = er.id`;
  }
}
