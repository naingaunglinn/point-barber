import { Injectable } from '@nestjs/common';
import {
  type EmployeeCreateBody,
  type EmployeeDto,
  type EmployeeStatusBody,
  type EmployeeUpdateBody,
  ErrorCode,
  type FieldError,
  type PublicRatingBody,
  type RevokeAllBody,
  type SessionDto,
  type WarningDto,
  isZawgyi,
  normalizeEmployeeMembers,
} from '@point/shared';

import { Clock } from '../../../common/clock/clock.js';
import { isEmployeeCodeTaken } from '../../../common/database/errors.js';
import { type Tx, TransactionRunner } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { isUuid } from '../../../common/http/uuid-v7.js';
import { Audit, SiteContent } from '../../platform/index.js';
import {
  type EmployeeRow,
  type EmployeeWrite,
  EmployeeWriteRepository,
} from '../repositories/employee-write.repository.js';
import {
  type ChangedMember,
  type Member,
  changedMembers,
  sameMillisecond,
} from './changed-members.js';
import { EmployeeDirectory } from './employee-directory.js';
import { EmployeeEvents } from './employee-events.js';

export const EMPLOYEE_UPDATE = 'employee.update';
export const EMPLOYEE_RATING_SET = 'employee.rating_set';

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
    private readonly events: EmployeeEvents,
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

  /** P1.EMP.05 — tasks 5.x. */
  setStatus(
    _id: string,
    _body: EmployeeStatusBody,
  ): Promise<EmployeeDto & { warnings: WarningDto[] }> {
    return notBuilt('5');
  }

  /** P1.EMP.12 — the same rules, code and audit action as the member of the update (design D3). */
  setRating(id: string, body: PublicRatingBody): Promise<{ public_rating: number | null }> {
    return this.runner.run(async (tx) => {
      const stored = await this.lock(tx, id);
      await this.apply(tx, stored, changedMembers(stored, { public_rating: body.public_rating }));
      return { public_rating: body.public_rating };
    });
  }

  /** P1.EMP.13 — tasks 7.x. */
  resendInvite(_id: string): Promise<void> {
    return notBuilt('7');
  }

  /** P1.EMP.14 — tasks 7.x. */
  cancelInvite(_id: string): Promise<EmployeeDto> {
    return notBuilt('7');
  }

  /** P1.EMP.15 — tasks 7.x. */
  sessions(_id: string): Promise<SessionDto[]> {
    return notBuilt('7');
  }

  /** P1.EMP.16 — tasks 7.x. */
  revokeAllSessions(_id: string, _body: RevokeAllBody): Promise<void> {
    return notBuilt('7');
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
