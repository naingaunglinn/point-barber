import { Injectable } from '@nestjs/common';
import type { EmployeeSort } from '@point/shared';
import { z } from 'zod';

import { likeText } from '../../../common/database/like-text.js';
import { PrismaService } from '../../../common/database/prisma.service.js';
import { TransactionScope } from '../../../common/database/transaction-scope.js';
import { Prisma } from '../../../generated/prisma/client.js';

// The one query of P1.EMP.01 (add-employee-management design D8): the employees a caller may see, one
// page, with the active branches and the active roles of the page aggregated in the same statement.

const branchSchema = z.object({
  id: z.uuid(),
  code: z.string(),
  name_mm: z.string(),
  name_en: z.string().nullable(),
  phone: z.string().nullable(),
  status: z.number(),
  is_public: z.boolean(),
});
const roleSchema = z.object({
  id: z.uuid(),
  name_mm: z.string(),
  name_en: z.string().nullable(),
});
const rowSchema = z.object({
  id: z.uuid(),
  employee_code: z.string(),
  name_mm: z.string(),
  name_en: z.string().nullable(),
  photo_url: z.string().nullable(),
  phone: z.string().nullable(),
  status: z.number(),
  login_status: z.number(),
  join_date: z.string().nullable(),
  branches: z.array(branchSchema),
  roles: z.array(roleSchema),
});
const totalSchema = z.object({ n: z.bigint() });

export type EmployeeListRow = z.infer<typeof rowSchema>;

export interface EmployeeListFilter {
  /** `all` — a company-scope holder; a list — the branches of a branch-scope holder. */
  readonly scope: 'all' | readonly string[];
  /** The Myanmar business date: "active" means `effective_from ≤ today ≤ coalesce(effective_to, today)`. */
  readonly today: string;
  readonly after?: string;
  /** Rows to read; the caller asks for one more than it shows. */
  readonly take: number;
  /** The search text (trimmed, not empty): a part of a name or the code, ignoring case (D8). */
  readonly q?: string;
  /** The digits of `q` for the phone branch (see phone-search.ts); absent when `q` has fewer than 3. */
  readonly phoneDigits?: string;
  /** An assignment active today at this branch. */
  readonly branchId?: string;
  /** An unrevoked assignment of this role. */
  readonly roleId?: string;
  readonly statuses?: readonly number[];
  /** `users.status`. */
  readonly loginStatus?: number;
  readonly sort: EmployeeSort;
}

// The sort expressions are fixed text, never request input: the value of `sort` is checked by the schema
// against EMPLOYEE_SORTS. A missing join date sorts last ascending and first descending, as PostgreSQL
// does, so one comparison finds the place after a cursor row.
type SortKey = 'name_mm' | 'employee_code' | 'join_date' | 'created_at';
const SORT_EXPRESSION: Record<SortKey, (alias: string) => string> = {
  name_mm: (a) => `${a}.name_mm`,
  employee_code: (a) => `${a}.employee_code`,
  join_date: (a) => `coalesce(${a}.join_date, 'infinity'::date)`,
  created_at: (a) => `${a}.created_at`,
};

// The stored phone as digits, a leading `0` read as `95` (the rule of phone-search.ts), computed in SQL:
// about a dozen employees, so no stored column or index (design D8 · reading 8).
const STORED_PHONE_DIGITS =
  Prisma.raw(`(CASE WHEN regexp_replace(e.phone, '[^0-9]', '', 'g') LIKE '0%'
  THEN '95' || substr(regexp_replace(e.phone, '[^0-9]', '', 'g'), 2)
  ELSE regexp_replace(e.phone, '[^0-9]', '', 'g') END)`);

const sortKey = (sort: EmployeeSort): SortKey => sort.replace(/^-/, '') as SortKey;

@Injectable()
export class EmployeeListRepository {
  constructor(private readonly prisma: PrismaService) {}

  private get db() {
    return TransactionScope.current()?.tx ?? this.prisma;
  }

  /** The employees in scope: company → all; branches → an active assignment at a branch of the scope. */
  private visible(filter: EmployeeListFilter) {
    if (filter.scope === 'all') return Prisma.sql`TRUE`;
    return Prisma.sql`EXISTS (
      SELECT 1 FROM employee_branches s
      WHERE s.employee_id = e.id AND s.branch_id = ANY(${[...filter.scope]}::uuid[])
        AND s.effective_from <= ${filter.today}::date
        AND coalesce(s.effective_to, ${filter.today}::date) >= ${filter.today}::date)`;
  }

  /** `q`, `branch_id`, `role_id`, `status` and `login_status` of the query (design D8); `TRUE` when none is given. */
  private narrowed(filter: EmployeeListFilter) {
    const parts: Prisma.Sql[] = [];
    if (filter.q !== undefined) {
      const like = `%${likeText(filter.q)}%`;
      const phone =
        filter.phoneDigits === undefined
          ? Prisma.empty
          : Prisma.sql`OR strpos(${STORED_PHONE_DIGITS}, ${filter.phoneDigits}) > 0`;
      parts.push(Prisma.sql`(e.name_mm ILIKE ${like} OR e.name_en ILIKE ${like}
        OR e.employee_code ILIKE ${like} ${phone})`);
    }
    if (filter.branchId !== undefined) {
      parts.push(Prisma.sql`EXISTS (
        SELECT 1 FROM employee_branches b
        WHERE b.employee_id = e.id AND b.branch_id = ${filter.branchId}::uuid
          AND b.effective_from <= ${filter.today}::date
          AND coalesce(b.effective_to, ${filter.today}::date) >= ${filter.today}::date)`);
    }
    if (filter.roleId !== undefined) {
      parts.push(Prisma.sql`EXISTS (
        SELECT 1 FROM employee_roles f
        WHERE f.employee_id = e.id AND f.role_id = ${filter.roleId}::uuid AND f.revoked_at IS NULL)`);
    }
    if (filter.statuses !== undefined && filter.statuses.length > 0) {
      parts.push(Prisma.sql`e.status = ANY(${[...filter.statuses]}::int[])`);
    }
    if (filter.loginStatus !== undefined) parts.push(Prisma.sql`u.status = ${filter.loginStatus}`);
    return parts.length === 0 ? Prisma.sql`TRUE` : Prisma.join(parts, ' AND ');
  }

  async total(filter: EmployeeListFilter): Promise<number> {
    const rows = await this.db.$queryRaw<unknown[]>`
      SELECT count(*) AS n FROM employees e JOIN users u ON u.id = e.user_id
      WHERE ${this.visible(filter)} AND ${this.narrowed(filter)}`;
    return Number(totalSchema.parse(rows[0]).n);
  }

  /** The place after the cursor row in the order of `filter.sort`, ties by `id` (ascending). */
  private after(filter: EmployeeListFilter): Prisma.Sql {
    if (filter.after === undefined) return Prisma.empty;
    const descending = filter.sort.startsWith('-');
    const key = SORT_EXPRESSION[sortKey(filter.sort)];
    const mine = Prisma.raw(key('e'));
    const cursor = Prisma.sql`(SELECT ${Prisma.raw(key('c'))} FROM employees c WHERE c.id = ${filter.after}::uuid)`;
    const cursorId = Prisma.sql`${filter.after}::uuid`;
    return descending
      ? Prisma.sql`AND (${mine} < ${cursor} OR (${mine} = ${cursor} AND e.id > ${cursorId}))`
      : Prisma.sql`AND (${mine} > ${cursor} OR (${mine} = ${cursor} AND e.id > ${cursorId}))`;
  }

  /** In the order of `filter.sort`, then `id`; after the row `filter.after` when it is given. */
  async page(filter: EmployeeListFilter): Promise<EmployeeListRow[]> {
    const key = SORT_EXPRESSION[sortKey(filter.sort)];
    const order = Prisma.raw(`${key('e')} ${filter.sort.startsWith('-') ? 'DESC' : 'ASC'}`);
    const rows = await this.db.$queryRaw<unknown[]>`
      SELECT e.id, e.employee_code, e.name_mm, e.name_en, e.photo_url, e.phone, e.status,
             u.status AS login_status, to_char(e.join_date, 'YYYY-MM-DD') AS join_date,
             coalesce((SELECT json_agg(json_build_object('id', b.id, 'code', b.code,
                         'name_mm', b.name_mm, 'name_en', b.name_en, 'phone', b.phone,
                         'status', b.status, 'is_public', b.is_public) ORDER BY b.code, b.id)
                       FROM branches b
                       WHERE b.id IN (SELECT eb.branch_id FROM employee_branches eb
                                      WHERE eb.employee_id = e.id
                                        AND eb.effective_from <= ${filter.today}::date
                                        AND coalesce(eb.effective_to, ${filter.today}::date)
                                            >= ${filter.today}::date)), '[]'::json) AS branches,
             coalesce((SELECT json_agg(json_build_object('id', r.id, 'name_mm', r.name_mm,
                         'name_en', r.name_en) ORDER BY r.name_mm, r.id)
                       FROM roles r
                       WHERE r.id IN (SELECT er.role_id FROM employee_roles er
                                      WHERE er.employee_id = e.id AND er.revoked_at IS NULL)),
                      '[]'::json) AS roles
      FROM employees e
      JOIN users u ON u.id = e.user_id
      WHERE ${this.visible(filter)} AND ${this.narrowed(filter)} ${this.after(filter)}
      ORDER BY ${order}, e.id
      LIMIT ${filter.take}`;
    return rows.map((row) => rowSchema.parse(row));
  }
}
