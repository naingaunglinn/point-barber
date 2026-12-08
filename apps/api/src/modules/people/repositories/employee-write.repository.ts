import { Injectable } from '@nestjs/common';
import { businessDateOf } from '@point/shared';

import { PrismaService } from '../../../common/database/prisma.service.js';
import type { Tx } from '../../../common/database/transaction-runner.js';

// The employee row as the update reads and writes it (add-employee-management design D3 step 2 · D4).

/** The members of `PATCH /v1/employees/{id}` that live on `employees`, as the API answers them. */
export interface EmployeeMembersRow {
  readonly employee_code: string;
  readonly name_mm: string;
  readonly name_en: string | null;
  readonly phone: string | null;
  /** A Myanmar calendar date, `YYYY-MM-DD`. */
  readonly join_date: string | null;
  readonly internal_notes: string | null;
  readonly public_profile: boolean;
  readonly public_specialty_mm: string | null;
  readonly public_specialty_en: string | null;
  readonly public_rating: number | null;
  readonly show_own_earnings: boolean | null;
}

export type EmployeeRow = EmployeeMembersRow & { readonly id: string; readonly updated_at: Date };

/** The members to write; a member that is absent is not written. */
export type EmployeeWrite = { readonly [K in keyof EmployeeMembersRow]?: EmployeeMembersRow[K] };

const MEMBERS = {
  id: true,
  employee_code: true,
  name_mm: true,
  name_en: true,
  phone: true,
  join_date: true,
  internal_notes: true,
  public_profile: true,
  public_specialty_mm: true,
  public_specialty_en: true,
  public_rating: true,
  show_own_earnings: true,
  updated_at: true,
} as const;

export interface EmployeeUser {
  readonly id: string;
  readonly status: number;
  readonly invite_last_sent_at: Date | null;
  readonly email: string;
  readonly ui_language: number | null;
  /** The employee's Myanmar name, the `{name}` of the invite mail. */
  readonly name_mm: string;
}

@Injectable()
export class EmployeeWriteRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** The employee row locked FOR UPDATE until commit (design D3); null when there is none. */
  async lockById(tx: Tx, id: string): Promise<EmployeeRow | null> {
    const locked = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM employees WHERE id = ${id}::uuid FOR UPDATE`;
    if (locked.length === 0) return null;
    const row = await tx.employees.findUniqueOrThrow({ where: { id }, select: MEMBERS });
    return {
      ...row,
      join_date: row.join_date === null ? null : businessDateOf(row.join_date),
      public_rating: row.public_rating === null ? null : Number(row.public_rating),
    };
  }

  /** The id of the employee's login user (a read; the device list takes no lock), null for no employee. */
  async userIdOfUnlocked(id: string): Promise<string | null> {
    const rows = await this.prisma.$queryRaw<{ user_id: string }[]>`
      SELECT user_id FROM employees WHERE id = ${id}::uuid`;
    return rows[0]?.user_id ?? null;
  }

  /** The login user of a locked employee: its id, status, `invite_last_sent_at`, e-mail and language, with the employee's name (D3 steps 5 – 6). */
  async userOf(tx: Tx, employeeId: string): Promise<EmployeeUser> {
    const row = await tx.employees.findUniqueOrThrow({
      where: { id: employeeId },
      select: {
        name_mm: true,
        users: {
          select: {
            id: true,
            status: true,
            invite_last_sent_at: true,
            email: true,
            ui_language: true,
          },
        },
      },
    });
    return { ...row.users, name_mm: row.name_mm };
  }

  /** The login user of the employee (the target of the events); null when there is no employee. */
  async userIdOf(tx: Tx, id: string): Promise<string | null> {
    const row = await tx.employees.findUnique({ where: { id }, select: { user_id: true } });
    return row?.user_id ?? null;
  }

  /** `employees.status` of a locked employee. */
  async statusOf(tx: Tx, id: string): Promise<number> {
    const row = await tx.employees.findUniqueOrThrow({ where: { id }, select: { status: true } });
    return row.status;
  }

  /** Sets `employees.status` and `updated_at` (P1.EMP.05). */
  async setStatus(tx: Tx, id: string, status: number, at: Date): Promise<void> {
    await tx.employees.update({ where: { id }, data: { status, updated_at: at } });
  }

  /** Writes exactly the given members and `updated_at`. */
  async updateMembers(tx: Tx, id: string, members: EmployeeWrite, at: Date): Promise<void> {
    const { join_date, ...rest } = members;
    await tx.employees.update({
      where: { id },
      data: {
        ...rest,
        // A `date` column holds a Myanmar calendar date; Prisma writes it at UTC midnight.
        ...(join_date === undefined
          ? {}
          : { join_date: join_date === null ? null : new Date(`${join_date}T00:00:00Z`) }),
        updated_at: at,
      },
    });
  }
}
