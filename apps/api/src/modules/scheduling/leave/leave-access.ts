import { Injectable } from '@nestjs/common';
import { LeaveStatus, todayMmt } from '@point/shared';

import { type Decision, type Target, decide } from '../../../common/access/decide.js';
import type { CanDeclaration } from '../../../common/access/declarations.js';
import type { GrantSet } from '../../../common/access/grant-set.js';
import { paramAt } from '../../../common/access/paths.js';
import {
  type LoadedTarget,
  OrSelfResolvers,
  TargetResolvers,
  routeKey,
} from '../../../common/access/resolvers.js';
import { Clock } from '../../../common/clock/clock.js';
import { PrismaService } from '../../../common/database/prisma.service.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { RequestContext } from '../../../common/http/request-context.js';
import { isUuid } from '../../../common/http/uuid-v7.js';
import { PeopleDirectory } from '../../people/index.js';
import { type LeaveDetailRow, LeavesRepository } from '../repositories/leaves.repository.js';

// Access to one leave (add-leave-requests design D1 · D2 · D3 · API-PERM-02 · ADR-012): the loader behind
// `params.id→entity.branch_ids` of the five routes that name a leave, the orSelf resolver `leave.parties`, and
// the handler policy `leave.cancel` of P2.LV.06 (owner 05/Nov/2026).

/**
 * The routes that take the loader: the reads P2.LV.04 / 09, the edit P2.LV.05, the decisions P2.LV.07 / 08.
 * The cancel route is `@Staff()` — its policy loads the leave itself, because its code depends on the status.
 */
export const LEAVE_ROUTES = [
  routeKey('GET', '/v1/leaves/:id'),
  routeKey('PATCH', '/v1/leaves/:id'),
  routeKey('GET', '/v1/leaves/:id/affected-bookings'),
  routeKey('POST', '/v1/leaves/:id/approve'),
  routeKey('POST', '/v1/leaves/:id/reject'),
];

/** The name of the orSelf resolver: the caller's employee is the leave's employee, or their user requested it. */
export const LEAVE_PARTIES = 'leave.parties';

const ENTITY = 'params.id→entity.branch_ids';

/**
 * The declaration P2.LV.06 is decided by, by the leave's status (design D3): an APPROVED leave needs
 * `leave.approve` — a party gets no exception; every other status is decided as `leave.delete` with the
 * parties, so a party reaches the state answer (200 for CANCELLED, 422 for REJECTED — LR1 = A).
 */
export function cancelDeclaration(status: number): CanDeclaration {
  return status === LeaveStatus.APPROVED
    ? { kind: 'can', code: 'leave.approve', branch: ENTITY }
    : { kind: 'can', code: 'leave.delete', branch: ENTITY, orSelf: LEAVE_PARTIES };
}

/** What the cancel policy sees of one leave. */
export interface CancelSubject {
  readonly status: number;
  /** The employee's branches with an assignment active today. */
  readonly branch_ids: readonly string[];
  /** The caller is the leave's employee or its requester. */
  readonly party: boolean;
}

/** The decision of the cancel policy: `null` for a leave that does not exist (a missing target). */
export function cancelDecision(subject: CancelSubject | null, grants: GrantSet): Decision {
  const declaration = cancelDeclaration(subject?.status ?? LeaveStatus.PENDING);
  // As the guard does: the parties count only where the declaration names them (an APPROVED leave: no one).
  const target: Target =
    subject === null
      ? { kind: 'missing' }
      : {
          kind: 'branches',
          branchIds: subject.branch_ids,
          match: 'any',
          self: declaration.orSelf !== undefined && subject.party,
        };
  return decide(declaration, grants, target, 'POST');
}

/** The members `leave.parties` and the policy read. */
interface LeaveParties {
  readonly employee_id: string;
  readonly requested_by_user_id: string;
}

const isParty = (leave: LeaveParties, caller: { userId: string; employeeId: string }): boolean =>
  leave.employee_id === caller.employeeId || leave.requested_by_user_id === caller.userId;

@Injectable()
export class LeaveAccess {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rows: LeavesRepository,
    private readonly directory: PeopleDirectory,
    private readonly clock: Clock,
  ) {}

  /** Registers the loader and the resolver at start-up (design D1). */
  register(targets: TargetResolvers, orSelf: OrSelfResolvers): void {
    targets.register(LEAVE_ROUTES, (id) => this.target(id));
    orSelf.register(LEAVE_PARTIES, async (parts, caller) => {
      const id = paramAt(parts, 'id');
      if (id === undefined || !isUuid(id)) return false;
      const leave = await this.rows.findById(this.prisma, id);
      return leave !== null && isParty(leave, caller);
    });
  }

  /** The leave and the branches of its employee with an assignment active today; null for an id that is no leave. */
  private async load(id: string): Promise<{ row: LeaveDetailRow; branch_ids: string[] } | null> {
    if (!isUuid(id)) return null;
    const row = await this.rows.findById(this.prisma, id);
    if (row === null) return null;
    const branch_ids = await this.directory.activeBranchIds(
      row.employee_id,
      todayMmt(this.clock.now()),
    );
    return { row, branch_ids };
  }

  /**
   * The leave's employee's branches with an assignment active today, `match: 'any'` — one covered branch is
   * enough, an employee with none is reached at company scope only (P1-RULE-11). Null for an id that is no leave.
   */
  async target(id: string): Promise<LoadedTarget | null> {
    const found = await this.load(id);
    if (found === null) return null;
    return {
      branch_ids: found.branch_ids,
      match: 'any',
      employee_id: found.row.employee_id,
      requested_by_user_id: found.row.requested_by_user_id,
    };
  }

  /**
   * The handler policy `leave.cancel` — the first statement of the cancel handler: loads the leave without a
   * lock and decides as `cancelDecision` says, raising a refusal exactly as the guard does. `statusNow` decides as
   * if the leave had that status — the re-check of a leave approved while the cancel waited for its row lock (D5).
   */
  async cancelPolicy(id: string, statusNow?: number): Promise<void> {
    const ctx = RequestContext.current();
    const grants = ctx?.grants;
    if (ctx === undefined || grants === undefined) {
      throw new Error('leave.cancel: the access guard built no grant set');
    }
    const caller = { userId: ctx.user_id ?? '', employeeId: ctx.employee_id ?? '' };
    const found = await this.load(id);
    const decision = cancelDecision(
      found === null
        ? null
        : {
            status: statusNow ?? found.row.status,
            branch_ids: found.branch_ids,
            party: isParty(found.row, caller),
          },
      grants,
    );
    if (!decision.allow) {
      throw new ProblemException(decision.code, decision.status, {
        ...(decision.required === undefined ? {} : { context: { required: decision.required } }),
      });
    }
  }
}
