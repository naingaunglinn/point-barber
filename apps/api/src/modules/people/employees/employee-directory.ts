import { Injectable } from '@nestjs/common';
import {
  type EmployeeDto,
  type EmployeeListItem,
  type EmployeeListQuery,
  ErrorCode,
  businessDateOf,
  toEmployeeView,
  toMmtIso,
  toMmtIsoMillis,
  todayMmt,
} from '@point/shared';

import { decide } from '../../../common/access/decide.js';
import { type ReadScope, inReadScope } from '../../../common/access/read-scope.js';
import { Clock } from '../../../common/clock/clock.js';
import { decodeCursor, encodeCursor } from '../../../common/http/cursor.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { RequestContext } from '../../../common/http/request-context.js';
import { isUuid } from '../../../common/http/uuid-v7.js';
import { SettingsReader } from '../../platform/index.js';
import { EmployeeDetailRepository } from '../repositories/employee-detail.repository.js';
import {
  type EmployeeListFilter,
  EmployeeListRepository,
} from '../repositories/employee-list.repository.js';
import { phoneSearchDigits } from './phone-search.js';

export interface EmployeePage {
  readonly items: EmployeeListItem[];
  readonly next_cursor: string | null;
  readonly total: number;
}

// What the employee endpoints read (add-employee-management design D1 · D6 · D8): the list with its scope,
// search, filters, sorts and cursor (tasks 2.5 · 2.6), and the detail with the self view (task 2.7).
@Injectable()
export class EmployeeDirectory {
  constructor(
    private readonly repository: EmployeeListRepository,
    private readonly details: EmployeeDetailRepository,
    private readonly settings: SettingsReader,
    private readonly clock: Clock,
  ) {}

  /** P1.EMP.01 — the employees the caller may see: `scope` is the guard's read scope (D8). */
  async list(query: EmployeeListQuery, scope: ReadScope): Promise<EmployeePage> {
    // A branch outside the caller's scope is an empty page, answered without a query (D8).
    if (query.branch_id !== undefined && !inReadScope(scope, query.branch_id)) {
      return { items: [], next_cursor: null, total: 0 };
    }
    const phone = query.q === undefined ? null : phoneSearchDigits(query.q);
    const filter: EmployeeListFilter = {
      scope,
      today: todayMmt(this.clock.now()),
      sort: query.sort,
      take: query.limit + 1,
      ...(query.cursor === undefined ? {} : { after: decodeCursor(query.cursor) }),
      ...(query.q === undefined || query.q === '' ? {} : { q: query.q }),
      ...(phone === null ? {} : { phoneDigits: phone }),
      ...(query.branch_id === undefined ? {} : { branchId: query.branch_id }),
      ...(query.role_id === undefined ? {} : { roleId: query.role_id }),
      ...(query.status === undefined ? {} : { statuses: query.status }),
      ...(query.login_status === undefined ? {} : { loginStatus: query.login_status }),
    };
    const [total, rows] = await Promise.all([
      this.repository.total(filter),
      this.repository.page(filter),
    ]);
    const shown = rows.slice(0, query.limit);
    const last = shown.at(-1);
    return {
      items: shown.map((row) => ({
        ...row,
        status: row.status as EmployeeListItem['status'],
        login_status: row.login_status as EmployeeListItem['login_status'],
        branches: row.branches.map((b) => ({
          ...b,
          status: b.status as EmployeeListItem['status'],
        })),
      })) as EmployeeListItem[],
      next_cursor: rows.length > query.limit && last !== undefined ? encodeCursor(last.id) : null,
      total,
    };
  }

  /**
   * P1.EMP.03 — the `Employee` of the five reads of design D6. The access guard has decided who may
   * read it (404 outside the scope, 403 for a caller with no code who is not the employee); the view is
   * the employee's own — without `internal_notes` and `show_own_earnings` — when the caller is that
   * employee and holds no `employee` code that reaches them. A holder who is also the employee gets the
   * full view.
   */
  async detail(id: string): Promise<EmployeeDto> {
    const employee = isUuid(id) ? await this.details.employee(id) : null;
    if (employee === null) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
    const [assignments, roles, sessions, settings] = await Promise.all([
      this.details.assignments(id),
      this.details.roles(id),
      this.details.sessionsCount(employee.users.id),
      this.settings.effective(['dashboard.show_own_earnings_all']),
    ]);
    const today = todayMmt(this.clock.now());
    const active = assignments.filter(
      (a) =>
        businessDateOf(a.effective_from) <= today &&
        (a.effective_to === null || businessDateOf(a.effective_to) >= today),
    );
    const { users: user } = employee;
    const view = toEmployeeView(
      {
        id: employee.id,
        employee_code: employee.employee_code,
        name_mm: employee.name_mm,
        name_en: employee.name_en,
        photo_url: employee.photo_url,
        phone: employee.phone,
        join_date: employee.join_date === null ? null : businessDateOf(employee.join_date),
        status: employee.status as EmployeeDto['status'],
        internal_notes: employee.internal_notes,
        public_profile: employee.public_profile,
        public_specialty_mm: employee.public_specialty_mm,
        public_specialty_en: employee.public_specialty_en,
        public_rating: employee.public_rating === null ? null : Number(employee.public_rating),
        show_own_earnings: employee.show_own_earnings,
        effective_show_own_earnings:
          employee.show_own_earnings ?? settings['dashboard.show_own_earnings_all'],
        user: {
          id: user.id,
          email: user.email,
          status: user.status as EmployeeDto['user']['status'],
          ui_language: user.ui_language as EmployeeDto['user']['ui_language'],
          invited_at: user.invited_at === null ? null : toMmtIso(user.invited_at),
          invite_last_sent_at:
            user.invite_last_sent_at === null ? null : toMmtIso(user.invite_last_sent_at),
          activated_at: user.activated_at === null ? null : toMmtIso(user.activated_at),
          last_login_at: user.last_login_at === null ? null : toMmtIso(user.last_login_at),
          login_locked_until:
            user.login_locked_until === null ? null : toMmtIso(user.login_locked_until),
        },
        branches: assignments.map((a) => ({
          id: a.id,
          branch: { ...a.branches, status: a.branches.status as 0 | 1 },
          effective_from: businessDateOf(a.effective_from),
          effective_to: a.effective_to === null ? null : businessDateOf(a.effective_to),
        })),
        roles: roles.map((r) => ({
          id: r.id,
          role: r.roles,
          scope_type: r.scope_type as 1 | 2,
          branch_ids: r.employee_role_branches.map((b) => b.branch_id),
          assigned_at: toMmtIso(r.assigned_at),
          revoked_at: r.revoked_at === null ? null : toMmtIso(r.revoked_at),
        })),
        sessions_count: sessions,
        created_at: toMmtIso(employee.created_at),
        // With its milliseconds: the value a client echoes as expected_updated_at (API-IDEM-04).
        updated_at: toMmtIsoMillis(employee.updated_at),
      },
      {
        self: this.isOwnView(
          employee.id,
          active.map((a) => a.branches.id),
        ),
      },
    );
    return view;
  }

  /** The caller is the employee and no `employee` code of theirs reaches the employee's active branches. */
  private isOwnView(employeeId: string, activeBranchIds: readonly string[]): boolean {
    const context = RequestContext.current();
    if (context?.employee_id !== employeeId) return false;
    if (context.grants === undefined) return true;
    const reads = decide(
      { kind: 'canView', module: 'employee' },
      context.grants,
      { kind: 'branches', branchIds: activeBranchIds, match: 'any' },
      'GET',
    );
    return !reads.allow;
  }
}
