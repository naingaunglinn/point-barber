import { Injectable } from '@nestjs/common';
import { PERMISSION_LIST_MAX, ROLE_LIST_MAX } from '@point/shared';

import { PrismaService } from '../../../common/database/prisma.service.js';
import type { Tx } from '../../../common/database/transaction-runner.js';

// The reads of add-role-permission-matrix (P1.PERM.01 · P1.RL.01 / 03 · design D7): the `roles`,
// `role_permissions`, `permissions` and `employee_roles` tables the `people` module owns. Three bounded
// queries for any number of roles — never one per role — and one for the catalogue.

export interface RoleRow {
  readonly id: string;
  readonly name_mm: string;
  readonly name_en: string | null;
  readonly description_mm: string | null;
  readonly description_en: string | null;
  readonly status: number;
  readonly archived_at: Date | null;
  readonly updated_at: Date;
  /** The non-archived codes of the role, sorted by code. */
  readonly permission_codes: readonly string[];
  /** The unrevoked `employee_roles` rows of the role, whatever the employee's status (reading 13). */
  readonly active_assignments: number;
}

export interface PermissionListRow {
  readonly code: string;
  readonly module: string;
  readonly action: string;
  readonly description: string | null;
}

const ROLE = {
  id: true,
  name_mm: true,
  name_en: true,
  description_mm: true,
  description_en: true,
  status: true,
  archived_at: true,
  updated_at: true,
} as const;

/** Plain code-unit order, so the answer does not depend on the database collation (RM3). */
const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

@Injectable()
export class RoleDirectoryRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Roles by `created_at, id` (RM3), at most ROLE_LIST_MAX; archived ones only when asked for. */
  async list(includeArchived: boolean): Promise<RoleRow[]> {
    const roles = await this.prisma.roles.findMany({
      where: includeArchived ? {} : { archived_at: null },
      select: ROLE,
      orderBy: [{ created_at: 'asc' }, { id: 'asc' }],
      take: ROLE_LIST_MAX,
    });
    return this.withCodesAndCounts(roles);
  }

  /**
   * One role, active or archived; null for an id that is no role. A write passes its own transaction
   * to read the row it has just written.
   */
  async detail(id: string, db: Tx | PrismaService = this.prisma): Promise<RoleRow | null> {
    const role = await db.roles.findUnique({ where: { id }, select: ROLE });
    if (role === null) return null;
    return (await this.withCodesAndCounts([role], db))[0] ?? null;
  }

  /** The non-archived rows of `permissions`, ordered by `module`, `code` (RM3). */
  async permissions(): Promise<PermissionListRow[]> {
    const rows = await this.prisma.permissions.findMany({
      where: { archived_at: null },
      select: { code: true, module: true, action: true, description: true },
      take: PERMISSION_LIST_MAX,
    });
    return rows.sort((a, b) => byText(a.module, b.module) || byText(a.code, b.code));
  }

  private async withCodesAndCounts(
    roles: readonly {
      readonly id: string;
      readonly name_mm: string;
      readonly name_en: string | null;
      readonly description_mm: string | null;
      readonly description_en: string | null;
      readonly status: number;
      readonly archived_at: Date | null;
      readonly updated_at: Date;
    }[],
    db: Tx | PrismaService = this.prisma,
  ): Promise<RoleRow[]> {
    if (roles.length === 0) return [];
    const ids = roles.map((role) => role.id);
    // One statement for the codes: a relation select would send a second query for the `permissions` rows.
    const links = await db.$queryRaw<{ role_id: string; code: string }[]>`
      SELECT rp.role_id::text AS role_id, p.code AS code
        FROM role_permissions rp
        JOIN permissions p ON p.id = rp.permission_id
       WHERE rp.role_id = ANY(${ids}::uuid[]) AND p.archived_at IS NULL
       LIMIT ${ROLE_LIST_MAX * PERMISSION_LIST_MAX}`;
    const counts = await db.employee_roles.groupBy({
      by: ['role_id'],
      where: { role_id: { in: ids }, revoked_at: null },
      _count: { _all: true },
    });
    const codesOf = new Map<string, string[]>();
    for (const link of links) {
      const codes = codesOf.get(link.role_id) ?? [];
      codes.push(link.code);
      codesOf.set(link.role_id, codes);
    }
    const countOf = new Map(counts.map((row) => [row.role_id, row._count._all]));
    return roles.map((role) => ({
      ...role,
      permission_codes: (codesOf.get(role.id) ?? []).sort(byText),
      active_assignments: countOf.get(role.id) ?? 0,
    }));
  }
}
