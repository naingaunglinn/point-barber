import { Injectable } from '@nestjs/common';
import {
  type BranchAssignBody,
  type BranchAssignment,
  type BranchEndBody,
  BranchStatus,
  ErrorCode,
  type WarningDto,
  todayMmt,
} from '@point/shared';
import { decide } from '../../../common/access/decide.js';
import type { GrantSet } from '../../../common/access/grant-set.js';
import { Clock } from '../../../common/clock/clock.js';
import { type Tx, TransactionRunner } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { RequestContext } from '../../../common/http/request-context.js';
import { isUuid, uuidV7 } from '../../../common/http/uuid-v7.js';
import { Audit, SiteContent } from '../../platform/index.js';
import {
  type AssignmentRow,
  EmployeeAssignmentsRepository,
} from '../repositories/employee-assignments.repository.js';
import { EmployeeWriteRepository } from '../repositories/employee-write.repository.js';
import { EmployeeEvents } from './employee-events.js';
import { StatusWarnings } from './status-warnings.js';

export const EMPLOYEE_BRANCH_ASSIGN = 'employee.branch_assign';
export const EMPLOYEE_BRANCH_END = 'employee.branch_end';

const ENTITY = 'employee_branches';

const notFound = () => new ProblemException(ErrorCode.NOT_FOUND, 404);

const toDto = ({ id, branch, effective_from, effective_to }: AssignmentRow): BranchAssignment => ({
  id,
  branch,
  effective_from,
  effective_to,
});

/** The grants the access guard built for this request (the guard always runs before the handler). */
function callerGrants(): GrantSet {
  const grants = RequestContext.current()?.grants;
  if (grants === undefined)
    throw new Error('employee assignments: the access guard built no grants');
  return grants;
}

// P1.EMP.07 / 08 (add-employee-management design D1 / D3 step 4). Lock order of design D1: the branch row
// `FOR SHARE` (assign only), then the employee row `FOR UPDATE`; every check runs after the locks.
@Injectable()
export class EmployeeAssignments {
  constructor(
    private readonly runner: TransactionRunner,
    private readonly clock: Clock,
    private readonly audit: Audit,
    private readonly site: SiteContent,
    private readonly employees: EmployeeWriteRepository,
    private readonly repository: EmployeeAssignmentsRepository,
    private readonly events: EmployeeEvents,
    private readonly warnings: StatusWarnings,
  ) {}

  /** P1.EMP.07 — an open assignment from `effective_from` (today by default). */
  assign(employeeId: string, body: BranchAssignBody): Promise<BranchAssignment> {
    return this.runner.run(async (tx) => {
      const now = this.clock.now();
      const today = todayMmt(now);
      const branch = await this.repository.lockBranch(tx, body.branch_id);
      if (branch === null) throw notFound();
      await this.lockEmployee(tx, employeeId);
      await this.assertReach(tx, employeeId, body.branch_id, today);
      // Owner CN3-B = A (07/Dec/2026 · Part 1 v1.15): an INACTIVE branch takes no new assignment (P1-RULE-09).
      if (branch.status === BranchStatus.INACTIVE) {
        throw new ProblemException(ErrorCode.BRANCH_INACTIVE, 422);
      }
      const from = body.effective_from ?? today;
      if (await this.repository.conflicts(tx, { employeeId, branchId: body.branch_id, from })) {
        throw new ProblemException(ErrorCode.ALREADY_EXISTS, 409, {
          context: { field: 'branch_id' },
        });
      }
      const id = uuidV7(now.getTime());
      await this.repository.insert(tx, { id, employeeId, branchId: body.branch_id, from }, now);
      await this.audit.emit({
        action: EMPLOYEE_BRANCH_ASSIGN,
        entity_type: ENTITY,
        entity_id: id,
        employee_id: employeeId,
        branch_id: body.branch_id,
        after: { branch_id: body.branch_id, effective_from: from },
      });
      await this.site.touch(tx, ['barbers']);
      await this.raiseScopeChanged(tx, employeeId);
      return toDto(await this.assignment(tx, id));
    });
  }

  /** P1.EMP.08 — sets `effective_to`; the same date again writes nothing, another date is 409. */
  end(
    employeeId: string,
    assignmentId: string,
    body: BranchEndBody,
  ): Promise<BranchAssignment & { warnings: WarningDto[] }> {
    return this.runner.run(async (tx) => {
      await this.lockEmployee(tx, employeeId);
      const row = isUuid(assignmentId) ? await this.repository.find(tx, assignmentId) : null;
      if (row === null || row.employee_id !== employeeId) throw notFound();
      const to = body.effective_to;
      if (to < row.effective_from) {
        throw new ProblemException(ErrorCode.VALIDATION, 400, {
          errors: [
            { field: 'effective_to', code: 'too_small', params: { minimum: row.effective_from } },
          ],
        });
      }
      let ended = row;
      if (row.effective_to === null) {
        await this.repository.setEnd(tx, row.id, to, this.clock.now());
        await this.audit.emit({
          action: EMPLOYEE_BRANCH_END,
          entity_type: ENTITY,
          entity_id: row.id,
          employee_id: employeeId,
          branch_id: row.branch.id,
          before: { effective_to: null },
          after: { effective_to: to },
        });
        await this.site.touch(tx, ['barbers']);
        await this.raiseScopeChanged(tx, employeeId);
        ended = await this.assignment(tx, row.id);
      } else if (row.effective_to === to) {
        this.audit.skip();
      } else {
        throw new ProblemException(ErrorCode.INVALID_TRANSITION, 409);
      }
      const warnings = await this.warnings.collect(tx, {
        employee_id: employeeId,
        branch_id: row.branch.id,
        after: to,
      });
      return { ...toDto(ended), warnings };
    });
  }

  /** The employee row locked `FOR UPDATE`; 404 for an id that is no employee. */
  private async lockEmployee(tx: Tx, employeeId: string): Promise<void> {
    const row = isUuid(employeeId) ? await this.employees.lockById(tx, employeeId) : null;
    if (row === null) throw notFound();
  }

  /**
   * Both locked texts again, now that the rows are locked (design D2): the caller's scope covers the target
   * branch, and the employee's active set — read under the lock — overlaps it (company scope reaches an
   * empty set). The guard decided on a read made before the lock.
   */
  private async assertReach(
    tx: Tx,
    employeeId: string,
    branchId: string,
    today: string,
  ): Promise<void> {
    const grants = callerGrants();
    const active = await this.repository.activeBranchIds(tx, employeeId, today);
    const declaration = { kind: 'can', code: EMPLOYEE_BRANCH_ASSIGN } as const;
    for (const target of [
      { kind: 'branches', branchIds: [branchId], match: 'all' },
      { kind: 'branches', branchIds: active, match: 'any' },
    ] as const) {
      const decision = decide(declaration, grants, target, 'POST');
      if (!decision.allow) {
        throw new ProblemException(decision.code, decision.status, {
          ...(decision.required === undefined ? {} : { context: { required: decision.required } }),
        });
      }
    }
  }

  private async assignment(tx: Tx, id: string): Promise<AssignmentRow> {
    const row = await this.repository.find(tx, id);
    if (row === null) throw new Error(`employee assignment ${id} vanished inside its transaction`);
    return row;
  }

  /** The employee's login user learns that their branches changed (RT-9), after the commit. */
  private async raiseScopeChanged(tx: Tx, employeeId: string): Promise<void> {
    const userId = await this.employees.userIdOf(tx, employeeId);
    if (userId !== null) this.events.scopeChanged(userId);
  }
}
