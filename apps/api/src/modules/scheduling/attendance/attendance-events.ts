import { Injectable } from '@nestjs/common';
import { type Room, attendanceClocked, toMmtIso, userRoom } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { type DomainEvent, DomainEvents } from '../../../common/events/domain-events.js';
import { RecipientDirectory } from '../../platform/index.js';

// The realtime event of a clock (add-attendance-clock design D7a · P5-RULE-19 · API-RT-01 / 02 · owner
// RT-11 = B): `attendance.clocked` after commit — never after a rollback or on a replay — to the employee's
// own `user:` room and the `user:` rooms of the users who hold `attendance.view` through a grant that covers the
// record's branch (branch-scope holders of that branch and company-scope holders). Never a `branch:` room or
// `company`. The payload holds ids, the action and the time; no name, note, amount or coordinate.

/** The code whose holders see other people's clock events (add-attendance-records adds it to the catalogue). */
export const ATTENDANCE_VIEW = 'attendance.view';

export interface ClockedRecord {
  readonly record_id: string;
  readonly employee_id: string;
  /** The employee's own user: the first room. */
  readonly employee_user_id: string;
  readonly branch_id: string;
  readonly action: 'in' | 'out' | 'auto_out';
  /** The instant of the action: the clock-in, the clock-out or the automatic close. */
  readonly at: Date;
  /** The user whose request caused it. */
  readonly actor_user_id: string;
}

/** The pure builder: the event for the given viewers' user ids (the employee's room comes first). */
export function clockedEvent(record: ClockedRecord, viewerUserIds: readonly string[]): DomainEvent {
  const rooms: Room[] = [...new Set([record.employee_user_id, ...viewerUserIds])].map(userRoom);
  return {
    name: attendanceClocked.name,
    payload: attendanceClocked.payload.parse({
      record_id: record.record_id,
      employee_id: record.employee_id,
      branch_id: record.branch_id,
      action: record.action,
      at: toMmtIso(record.at),
      actor_user_id: record.actor_user_id,
    }),
    rooms,
  };
}

@Injectable()
export class AttendanceEvents {
  constructor(
    private readonly events: DomainEvents,
    private readonly holders: RecipientDirectory,
  ) {}

  /** Collects `attendance.clocked` inside the transaction; the viewers are read there too. */
  async clocked(tx: Tx, record: ClockedRecord): Promise<void> {
    const reads = this.holders.get();
    const branchHolders = await reads.branchScopeHolders(tx, ATTENDANCE_VIEW, record.branch_id);
    const companyHolders = await reads.companyScopeHolders(tx, ATTENDANCE_VIEW);
    this.events.collect(clockedEvent(record, [...branchHolders, ...companyHolders]));
  }
}
