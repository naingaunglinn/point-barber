import { Injectable } from '@nestjs/common';
import { ROLE_HOLDERS_MAX, RoleStatus } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';

// The rows add-role-permission-matrix writes (design D1 / D5): `roles` and `role_permissions` (the
// module map gives both to `people`). Every method takes the caller's transaction. The role row is the
// lock of its own writes; the check order lives in `Roles`.

export interface RoleLocked {
  readonly id: string;
  readonly name_mm: string;
  readonly name_en: string | null;
  readonly description_mm: string | null;
  readonly description_en: string | null;
  readonly status: number;
  readonly archived_at: Date | null;
  readonly updated_at: Date;
}

export interface PermissionLookup {
  readonly id: string;
  readonly code: string;
  readonly archived_at: Date | null;
}

/** The members a PATCH writes; a member left out is not written. */
export interface RoleTextWrite {
  readonly name_mm?: string;
  readonly name_en?: string | null;
  readonly description_mm?: string | null;
  readonly description_en?: string | null;
}

@Injectable()
export class RoleWriteRepository {
  /** The role row locked FOR UPDATE until commit (design D5); null when there is none. */
  async lockById(tx: Tx, id: string): Promise<RoleLocked | null> {
    const locked = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM roles WHERE id = ${id}::uuid FOR UPDATE`;
    if (locked.length === 0) return null;
    return tx.roles.findUnique({
      where: { id },
      select: {
        id: true,
        name_mm: true,
        name_en: true,
        description_mm: true,
        description_en: true,
        status: true,
        archived_at: true,
        updated_at: true,
      },
    });
  }

  /** The rows of `permissions` for these codes, archived ones included (the caller refuses them). */
  permissionsByCode(tx: Tx, codes: readonly string[]): Promise<PermissionLookup[]> {
    return tx.permissions.findMany({
      where: { code: { in: [...codes] } },
      select: { id: true, code: true, archived_at: true },
    });
  }

  /** The permission rows a role holds now: id and code, for the diff of a set replacement. */
  async linksOf(
    tx: Tx,
    roleId: string,
  ): Promise<{ id: string; permission_id: string; code: string }[]> {
    const rows = await tx.role_permissions.findMany({
      where: { role_id: roleId, permissions: { archived_at: null } },
      select: { id: true, permission_id: true, permissions: { select: { code: true } } },
    });
    return rows.map((row) => ({
      id: row.id,
      permission_id: row.permission_id,
      code: row.permissions.code,
    }));
  }

  /** A new ACTIVE role; a name the company already holds violates roles_company_name_mm_active. */
  async insertRole(
    tx: Tx,
    row: RoleTextWrite & {
      readonly id: string;
      readonly company_id: string;
      readonly name_mm: string;
      readonly at: Date;
    },
  ): Promise<void> {
    const { at, ...members } = row;
    await tx.roles.create({
      data: { ...members, status: RoleStatus.ACTIVE, created_at: at, updated_at: at },
    });
  }

  async insertLinks(
    tx: Tx,
    roleId: string,
    links: readonly { readonly id: string; readonly permission_id: string }[],
    at: Date,
  ): Promise<void> {
    if (links.length === 0) return;
    await tx.role_permissions.createMany({
      data: links.map((link) => ({
        id: link.id,
        role_id: roleId,
        permission_id: link.permission_id,
        created_at: at,
      })),
    });
  }

  /** Removes the link rows of a set replacement (a link is not a record of its own — D-DAT-05). */
  async removeLinks(tx: Tx, linkIds: readonly string[]): Promise<void> {
    if (linkIds.length === 0) return;
    // hard-delete: D-DAT-05 — a role's permission set is replaced whole; the change is kept in the role.permissions_set audit row
    await tx.role_permissions.deleteMany({ where: { id: { in: [...linkIds] } } });
  }

  /** Writes exactly the given members and `updated_at`. */
  async updateMembers(tx: Tx, id: string, members: RoleTextWrite, at: Date): Promise<void> {
    await tx.roles.update({ where: { id }, data: { ...members, updated_at: at } });
  }

  /** `updated_at` alone: a set replacement touches the role it changes. */
  async touch(tx: Tx, id: string, at: Date): Promise<void> {
    await tx.roles.update({ where: { id }, data: { updated_at: at } });
  }

  /** The unrevoked assignments of the role, whatever the employee's status (P1-RULE-09 · reading 13). */
  async activeAssignments(tx: Tx, roleId: string): Promise<number> {
    return tx.employee_roles.count({ where: { role_id: roleId, revoked_at: null } });
  }

  /**
   * The users of the employees who hold an unrevoked assignment of the role — the sessions a set replacement reaches
   * (RM12), at most `ROLE_HOLDERS_MAX` (RM4). One employee holds a role once, so each user appears once.
   */
  async holderUserIds(tx: Tx, roleId: string): Promise<string[]> {
    const rows = await tx.employee_roles.findMany({
      where: { role_id: roleId, revoked_at: null },
      select: { employees: { select: { user_id: true } } },
      orderBy: { id: 'asc' },
      take: ROLE_HOLDERS_MAX,
    });
    return rows.map((row) => row.employees.user_id);
  }

  /** `status = 0` and `archived_at` (the row stays: assignments keep their history, RM6). */
  async archive(tx: Tx, id: string, at: Date): Promise<void> {
    await tx.roles.update({
      where: { id },
      data: { status: RoleStatus.INACTIVE, archived_at: at, updated_at: at },
    });
  }
}
