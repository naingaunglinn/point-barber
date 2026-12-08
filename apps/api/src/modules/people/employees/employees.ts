import { Injectable } from '@nestjs/common';
import {
  type EmployeeCreateBody,
  type EmployeeDto,
  type EmployeeStatusBody,
  type EmployeeUpdateBody,
  EmployeeStatus,
  ErrorCode,
  type FieldError,
  type PublicRatingBody,
  type RevokeAllBody,
  RevokeReason,
  type SessionDto,
  UserStatus,
  type WarningDto,
  isZawgyi,
  normalizeEmployeeMembers,
  toMmtIso,
  todayMmt,
} from '@point/shared';

import { Clock } from '../../../common/clock/clock.js';
import { isEmployeeCodeTaken } from '../../../common/database/errors.js';
import { type Tx, TransactionRunner } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { RequestContext } from '../../../common/http/request-context.js';
import { isUuid } from '../../../common/http/uuid-v7.js';
import { UserAccounts } from '../../../common/identity/user-accounts.js';
import { Audit, SiteContent } from '../../platform/index.js';
import { CurrentCompany } from '../company/current-company.js';
import { EmployeeAssignmentsRepository } from '../repositories/employee-assignments.repository.js';
import {
  type EmployeeRow,
  type EmployeeWrite,
  EmployeeWriteRepository,
} from '../repositories/employee-write.repository.js';
import { CompanyAdmin } from '../roles/company-admin.js';
import {
  type ChangedMember,
  type Member,
  changedMembers,
  sameMillisecond,
} from './changed-members.js';
import { EmployeeDirectory } from './employee-directory.js';
import { SessionAdminEvents } from './session-admin-events.js';
import { EmployeeEvents } from './employee-events.js';
import { InviteMail } from './invite-mail.js';
import { StatusWarnings } from './status-warnings.js';

export const EMPLOYEE_UPDATE = 'employee.update';
export const EMPLOYEE_RATING_SET = 'employee.rating_set';
export const EMPLOYEE_INVITE_RESEND = 'employee.invite_resend';
export const EMPLOYEE_INVITE_CANCEL = 'employee.invite_cancel';
export const EMPLOYEE_STATUS = 'employee.status';
export const SESSION_REVOKED = 'session.revoked';

/** API-LIM-02: an invite is resent at most once every 60 seconds. */
const INVITE_COOLDOWN_MS = 60_000;

const ENTITY = 'employees';
/** The members the public website shows (API-PUB-03): a change of one queues the refresh of the barbers. */
const WEBSITE_MEMBERS: ReadonlySet<Member> = new Set([
  'name_mm',
  'name_en',
  'public_profile',
  'public_specialty_mm',
  'public_specialty_en',
  'public_rating',
]);
/** The text members checked for Zawgyi after the schema passed (API-SHAPE-05 · design D4). */
const ZAWGYI_MEMBERS = [
  'name_mm',
  'name_en',
  'internal_notes',
  'public_specialty_mm',
  'public_specialty_en',
] as const;

const notFound = () => new ProblemException(ErrorCode.NOT_FOUND, 404);

/** 409 `invalid_transition` with the user's current status (P1.EMP.13 / 14). */
const invalidTransition = (status: number) =>
  new ProblemException(ErrorCode.INVALID_TRANSITION, 409, { context: { status } });

/** 429 with `retry_after` and the same `Retry-After` header (API-LIM-02). */
const rateLimited = (retryAfter: number) =>
  new ProblemException(ErrorCode.RATE_LIMITED, 429, {
    extensions: { retry_after: retryAfter },
    headers: { 'Retry-After': String(retryAfter) },
  });

/** The members of an update body as they are written: normalised text, `photo_attachment_id` not yet. */
function writeOf(body: EmployeeUpdateBody): EmployeeWrite {
  const { employee_code, public_profile, public_rating, show_own_earnings } = body;
  return {
    ...(employee_code === undefined ? {} : { employee_code }),
    ...normalizeEmployeeMembers(body),
    ...(public_profile === undefined ? {} : { public_profile }),
    ...(public_rating === undefined ? {} : { public_rating }),
    ...(show_own_earnings === undefined ? {} : { show_own_earnings }),
  };
}

function assertNoZawgyi(write: EmployeeWrite): void {
  const errors: FieldError[] = ZAWGYI_MEMBERS.flatMap((member) => {
    const value = write[member];
    return typeof value === 'string' && isZawgyi(value)
      ? [{ field: member, code: ErrorCode.ZAWGYI_TEXT }]
      : [];
  });
  if (errors.length > 0) throw new ProblemException(ErrorCode.ZAWGYI_TEXT, 400, { errors });
}

const valuesOf = (changes: readonly ChangedMember[], side: 'before' | 'after') =>
  Object.fromEntries(changes.map((change) => [change.member, change[side]]));

// The write side of the employee endpoints (add-employee-management design D1). Each method not built
// yet throws until the task named on it.
const notBuilt = (task: string): never => {
  throw new Error(`not built yet: add-employee-management task ${task}`);
};

@Injectable()
export class Employees {
  constructor(
    private readonly repository: EmployeeWriteRepository,
    private readonly runner: TransactionRunner,
    private readonly audit: Audit,
    private readonly site: SiteContent,
    private readonly clock: Clock,
    private readonly directory: EmployeeDirectory,
    private readonly accounts: UserAccounts,
    private readonly sessionEvents: SessionAdminEvents,
    private readonly events: EmployeeEvents,
    private readonly company: CurrentCompany,
    private readonly admins: CompanyAdmin,
    private readonly assignments: EmployeeAssignmentsRepository,
    private readonly invite: InviteMail,
    private readonly warnings: StatusWarnings,
  ) {}

  /** P1.EMP.02 — tasks 3.x. */
  create(_body: EmployeeCreateBody): Promise<EmployeeDto> {
    return notBuilt('3');
  }

  /**
   * P1.EMP.04 — only the members sent (design D3 step 2 · D4): the employee row locked, the stale check,
   * the Zawgyi check, the diff; a request that changes nothing writes nothing.
   */
  update(id: string, body: EmployeeUpdateBody): Promise<EmployeeDto> {
    return this.runner.run(async (tx) => {
      const stored = await this.lock(tx, id);
      if (
        body.expected_updated_at !== undefined &&
        !sameMillisecond(stored.updated_at, body.expected_updated_at)
      ) {
        throw new ProblemException(ErrorCode.CONFLICT, 409);
      }
      const write = writeOf(body);
      assertNoZawgyi(write);
      await this.apply(tx, stored, changedMembers(stored, write));
      return this.directory.detail(id);
    });
  }

  /**
   * P1.EMP.05 — design D3 step 3, lock order of D1: `coadmin` (leaving only), the employee row, the user
   * row, then the sessions and the assignments, all in one transaction. The same status writes nothing.
   * Leaving (0, 2, 3) refuses the last company admin, then ends the open assignments, signs the person out
   * (reason 4) and disables the login; 1 enables the login again and restores nothing else (task 5.4).
   * Leaving then asks `StatusWarnings` (after the writes, design D7); re-activation answers `[]`.
   */
  setStatus(
    id: string,
    body: EmployeeStatusBody,
  ): Promise<EmployeeDto & { warnings: WarningDto[] }> {
    return this.runner.run(async (tx) => {
      const leaving = body.status !== EmployeeStatus.ACTIVE;
      if (leaving) await this.admins.lock(tx, await this.company.id(tx));
      await this.lock(tx, id);
      const before = await this.repository.statusOf(tx, id);
      if (before === body.status) {
        this.audit.skip();
        return { ...(await this.directory.detail(id)), warnings: [] };
      }
      if (leaving && (await this.admins.isCompanyAdmin(id, tx))) {
        if (!(await this.admins.otherActiveExists(tx, id))) {
          throw new ProblemException(ErrorCode.LAST_ADMIN, 409);
        }
      }
      const now = this.clock.now();
      const open = leaving ? await this.assignments.openOf(tx, id) : [];
      const date = body.effective_date ?? todayMmt(now);
      const latest = open
        .map((row) => row.effective_from)
        .sort()
        .at(-1);
      if (latest !== undefined && date < latest) {
        throw new ProblemException(ErrorCode.VALIDATION, 400, {
          errors: [{ field: 'effective_date', code: 'too_small', params: { minimum: latest } }],
        });
      }
      await this.repository.setStatus(tx, id, body.status, now);
      const user = await this.repository.userOf(tx, id);
      if (leaving) {
        await this.accounts.setStatus(tx, user.id, UserStatus.DISABLED);
        await this.accounts.revokeAllSessions(
          tx,
          user.id,
          RevokeReason.ACCOUNT_INACTIVE,
          RequestContext.current()?.user_id ?? null,
        );
        for (const row of open) await this.assignments.setEnd(tx, row.id, date, now);
      } else {
        await this.accounts.reactivate(tx, user.id);
      }
      const warnings = leaving
        ? await this.warnings.collect(tx, {
            employee_id: id,
            status: body.status,
            effective_date: date,
            now,
          })
        : [];
      await this.audit.emit({
        action: EMPLOYEE_STATUS,
        entity_type: ENTITY,
        entity_id: id,
        employee_id: id,
        before: { status: before },
        after: { status: body.status },
        reason: body.reason ?? null,
      });
      if (open.length > 0) await this.site.touch(tx, ['barbers']);
      if (leaving) this.events.deactivated(id, user.id);
      return { ...(await this.directory.detail(id)), warnings };
    });
  }

  /** P1.EMP.12 — the same rules, code and audit action as the member of the update (design D3). */
  setRating(id: string, body: PublicRatingBody): Promise<{ public_rating: number | null }> {
    return this.runner.run(async (tx) => {
      const stored = await this.lock(tx, id);
      await this.apply(tx, stored, changedMembers(stored, { public_rating: body.public_rating }));
      return { public_rating: body.public_rating };
    });
  }

  /**
   * P1.EMP.13 — design D3 step 5: employee row locked, the user must be INVITED (409), at least 60
   * seconds since the last send (429), then the send time is stored and the audit row written.
   * The `auth.invite` e-mail is queued in the same transaction (task 3.7); no token is ever created.
   */
  resendInvite(id: string): Promise<{ invite_last_sent_at: string }> {
    return this.runner.run(async (tx) => {
      await this.lock(tx, id);
      const user = await this.repository.userOf(tx, id);
      if (user.status !== UserStatus.INVITED) throw invalidTransition(user.status);
      const now = this.clock.now();
      if (user.invite_last_sent_at !== null) {
        const left = INVITE_COOLDOWN_MS - (now.getTime() - user.invite_last_sent_at.getTime());
        if (left > 0) throw rateLimited(Math.ceil(left / 1000));
      }
      await this.invite.send(tx, user, user.name_mm);
      await this.audit.emit({
        action: EMPLOYEE_INVITE_RESEND,
        entity_type: 'users',
        entity_id: user.id,
        employee_id: id,
      });
      return { invite_last_sent_at: toMmtIso(now) };
    });
  }

  /** P1.EMP.14 — the INVITED user becomes DISABLED; the employee and the assignments stay. */
  cancelInvite(id: string): Promise<EmployeeDto> {
    return this.runner.run(async (tx) => {
      await this.lock(tx, id);
      const user = await this.repository.userOf(tx, id);
      if (user.status !== UserStatus.INVITED) throw invalidTransition(user.status);
      await this.accounts.cancelInvite(tx, user.id);
      await this.audit.emit({
        action: EMPLOYEE_INVITE_CANCEL,
        entity_type: 'users',
        entity_id: user.id,
        employee_id: id,
        before: { status: UserStatus.INVITED },
        after: { status: UserStatus.DISABLED },
      });
      return this.directory.detail(id);
    });
  }

  /** P1.EMP.15 — `{ items }` of the user's unrevoked sessions (D10). */
  async sessions(id: string): Promise<{ items: SessionDto[] }> {
    const employee = isUuid(id) ? await this.repository.userIdOfUnlocked(id) : null;
    if (employee === null) throw notFound();
    const items = await this.accounts.sessionsOf(
      employee,
      RequestContext.current()?.session_id ?? null,
    );
    return { items };
  }

  /**
   * P1.EMP.16 — every unrevoked session of the employee's user gets `revoke_reason = 3` in one
   * transaction, one audit row for the whole request, and the events after the commit. Nothing to
   * revoke writes nothing. The user's status does not change.
   */
  revokeAllSessions(id: string, body: RevokeAllBody): Promise<void> {
    return this.runner.run(async (tx) => {
      await this.lock(tx, id);
      const user = await this.repository.userOf(tx, id);
      const byUserId = RequestContext.current()?.user_id ?? null;
      const count = await this.accounts.revokeAllSessions(
        tx,
        user.id,
        RevokeReason.ADMIN_REVOKE_ALL,
        byUserId,
      );
      if (count === 0) {
        this.audit.skip();
        return;
      }
      await this.audit.emit({
        action: SESSION_REVOKED,
        entity_type: 'users',
        entity_id: user.id,
        employee_id: id,
        after: { count, revoke_reason: RevokeReason.ADMIN_REVOKE_ALL },
        reason: body.reason ?? null,
      });
      this.sessionEvents.sessionsRevokedByAdmin({
        user_id: user.id,
        count,
        by_user_id: byUserId,
      });
    });
  }

  /** The employee row locked first (design D3); 404 for an id that is no employee. */
  private async lock(tx: Tx, id: string): Promise<EmployeeRow> {
    const row = isUuid(id) ? await this.repository.lockById(tx, id) : null;
    if (row === null) throw notFound();
    return row;
  }

  /**
   * Writes the changed members, one audit row each for the profile members and the rating, and queues
   * the refresh of the barbers when the site shows one of them. No change: no UPDATE, no audit row, no
   * job, the stored `updated_at` (D4).
   */
  private async apply(
    tx: Tx,
    stored: EmployeeRow,
    changes: readonly ChangedMember[],
  ): Promise<void> {
    if (changes.length === 0) {
      this.audit.skip();
      return;
    }
    try {
      await this.repository.updateMembers(
        tx,
        stored.id,
        valuesOf(changes, 'after') as EmployeeWrite,
        this.clock.now(),
      );
    } catch (error) {
      // A code another employee holds: the unique index decides a race (409, `context.field`).
      if (isEmployeeCodeTaken(error)) {
        throw new ProblemException(ErrorCode.ALREADY_EXISTS, 409, {
          context: { field: 'employee_code' },
        });
      }
      throw error;
    }
    const rating = changes.filter((change) => change.member === 'public_rating');
    const profile = changes.filter((change) => change.member !== 'public_rating');
    for (const [action, rows] of [
      [EMPLOYEE_UPDATE, profile],
      [EMPLOYEE_RATING_SET, rating],
    ] as const) {
      if (rows.length === 0) continue;
      await this.audit.emit({
        action,
        entity_type: ENTITY,
        entity_id: stored.id,
        employee_id: stored.id,
        before: valuesOf(rows, 'before'),
        after: valuesOf(rows, 'after'),
      });
    }
    if (changes.some((change) => WEBSITE_MEMBERS.has(change.member))) {
      await this.site.touch(tx, ['barbers']);
    }
    // After the commit, the employee's session learns the new earnings flag (P1-RULE-06 · API-RT-03).
    if (changes.some((change) => change.member === 'show_own_earnings')) {
      const userId = await this.repository.userIdOf(tx, stored.id);
      if (userId !== null) this.events.flagChanged(userId);
    }
  }
}
