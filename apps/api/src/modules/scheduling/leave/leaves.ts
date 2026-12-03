import { Injectable } from '@nestjs/common';
import {
  type Leave,
  type LeaveAffectedBooking,
  type LeaveApproveBody,
  type LeaveCancelBody,
  type LeaveCreateBody,
  type LeavePage,
  type LeaveRejectBody,
  type LeaveUpdateBody,
  type LeavesQuery,
  type MyLeavesQuery,
  todayMmt,
} from '@point/shared';

import { type Scope, reaches } from '../../../common/access/grant-set.js';
import { Clock } from '../../../common/clock/clock.js';
import { PrismaService } from '../../../common/database/prisma.service.js';
import { decodeCursor, encodeCursor } from '../../../common/http/cursor.js';
import { PeopleDirectory } from '../../people/index.js';
import { LeavesRepository } from '../repositories/leaves.repository.js';
import { toLeave } from './leave-mapper.js';

// The leave service (add-leave-requests design D1). A2 holds the two lists (P2.LV.01 / 02); a write or a read
// of one leave that a later part builds throws until that part lands, so a route declared by A2 never answers
// with a half-built result: create and edit come with A3, approve / reject / cancel and the reads of one leave
// with A4.

/** The audit actions of the five writes (P2-RULE-12). */
export const LEAVE_REQUEST = 'leave.request';
export const LEAVE_UPDATE = 'leave.update';
export const LEAVE_CANCEL = 'leave.cancel';
export const LEAVE_APPROVE = 'leave.approve';
export const LEAVE_REJECT = 'leave.reject';

/** The caller of a leave write: their user and their own employee. */
export interface LeaveActor {
  readonly user_id: string;
  readonly employee_id: string;
}

const EMPTY: LeavePage = { items: [], next_cursor: null, total: null };

interface PageQuery {
  readonly status?: readonly number[] | undefined;
  readonly cursor?: string | undefined;
  readonly limit: number;
  readonly from?: string | undefined;
  readonly to?: string | undefined;
}

@Injectable()
export class Leaves {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rows: LeavesRepository,
    private readonly directory: PeopleDirectory,
    private readonly clock: Clock,
  ) {}

  /**
   * P2.LV.01 — the leaves of the employees assigned today at a branch in `scope` (every employee at company
   * scope). `branch_id` outside the scope is an empty page, answered without a query; `employee_id` narrows
   * the same set.
   */
  async list(query: LeavesQuery, scope: Scope): Promise<LeavePage> {
    const today = todayMmt(this.clock.now());
    let employeeIds: string[] | null = null;
    if (query.branch_id !== undefined) {
      if (!reaches(scope, query.branch_id)) return EMPTY;
      employeeIds = await this.directory.employeesAssignedTo(this.prisma, [query.branch_id], today);
    } else if (!scope.all) {
      employeeIds = await this.directory.employeesAssignedTo(
        this.prisma,
        [...scope.branchIds],
        today,
      );
    }
    if (query.employee_id !== undefined) {
      const wanted = query.employee_id;
      employeeIds = employeeIds === null ? [wanted] : employeeIds.filter((id) => id === wanted);
    }
    return this.page(query, employeeIds);
  }

  /** P2.LV.02 — the leaves whose employee is the caller's, whoever requested them. */
  listOwn(employeeId: string, query: MyLeavesQuery): Promise<LeavePage> {
    return this.page(query, [employeeId]);
  }

  private async page(query: PageQuery, employeeIds: readonly string[] | null): Promise<LeavePage> {
    const rows = await this.rows.page(this.prisma, {
      employee_ids: employeeIds,
      statuses: query.status ?? null,
      from: query.from ?? null,
      to: query.to ?? null,
      after: query.cursor === undefined ? null : decodeCursor(query.cursor),
      limit: query.limit,
    });
    const shown = rows.slice(0, query.limit);
    const names = await this.directory.employeeNames(
      this.prisma,
      shown.map((row) => row.employee_id),
    );
    const items = shown.flatMap((row) => {
      const employee = names.get(row.employee_id);
      return employee === undefined ? [] : [toLeave(row, employee)];
    });
    const last = shown.at(-1);
    return {
      items,
      next_cursor: rows.length > query.limit && last !== undefined ? encodeCursor(last.id) : null,
      total: null,
    };
  }

  // ———— built by the later parts ————

  /** P2.LV.03 — part A3. */
  create(body: LeaveCreateBody, actor: LeaveActor): Promise<Leave> {
    return this.notBuilt('create (A3)', body, actor);
  }

  /** P2.LV.05 — part A3. */
  update(id: string, body: LeaveUpdateBody, actor: LeaveActor): Promise<Leave> {
    return this.notBuilt('update (A3)', id, body, actor);
  }

  /** P2.LV.06 — part A4. */
  cancel(id: string, body: LeaveCancelBody, actor: LeaveActor): Promise<Leave> {
    return this.notBuilt('cancel (A4)', id, body, actor);
  }

  /** P2.LV.07 — part A4. */
  approve(id: string, body: LeaveApproveBody, actor: LeaveActor): Promise<Leave> {
    return this.notBuilt('approve (A4)', id, body, actor);
  }

  /** P2.LV.08 — part A4. */
  reject(id: string, body: LeaveRejectBody, actor: LeaveActor): Promise<Leave> {
    return this.notBuilt('reject (A4)', id, body, actor);
  }

  /** P2.LV.04 — part A4. */
  get(id: string): Promise<Leave> {
    return this.notBuilt('get (A4)', id);
  }

  /** P2.LV.09 — part A4. */
  affectedBookings(id: string): Promise<{ items: LeaveAffectedBooking[] }> {
    return this.notBuilt('affected bookings (A4)', id);
  }

  private notBuilt(part: string, ...inputs: readonly unknown[]): Promise<never> {
    return Promise.reject(
      new Error(`add-leave-requests: ${part} is not built yet (${inputs.length} inputs)`),
    );
  }
}
