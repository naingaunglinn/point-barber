import { randomUUID } from 'node:crypto';

import { DayPortion, LeaveStatus, type StatusCode } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';

import type { PrismaService } from '../../src/common/database/prisma.service.js';
import type { FixturePerson } from '../helpers/seeded.js';

// Leaves written directly, so the lists and the rules can be tested without the write endpoints of a later
// part (add-leave-requests design D12 · "builders"). Test data only; the type is Paid leave unless given.

const { employees, users, leaveTypes } = FIXTURE_IDS;

export interface LeaveSpec {
  readonly employee: FixturePerson;
  /** The person who requested it; the employee unless given. */
  readonly requestedBy?: FixturePerson;
  /** `YYYY-MM-DD`; `end` is `start` unless given. */
  readonly start: string;
  readonly end?: string;
  readonly status?: StatusCode<'leaves'>;
  readonly portion?: DayPortion;
  readonly typeId?: string;
  readonly reason?: string;
  readonly createdAt?: Date;
}

/** One leave (PENDING FULL Paid leave of one day unless given); returns its id. */
export async function leaveRow(prisma: PrismaService, spec: LeaveSpec): Promise<string> {
  const id = randomUUID();
  const at = spec.createdAt ?? new Date('2026-10-05T09:00:00+06:30');
  await prisma.leaves.create({
    data: {
      id,
      employee_id: employees[spec.employee],
      leave_type_id: spec.typeId ?? leaveTypes.PAID_LEAVE,
      start_date: new Date(`${spec.start}T00:00:00Z`),
      end_date: new Date(`${spec.end ?? spec.start}T00:00:00Z`),
      day_portion: spec.portion ?? DayPortion.FULL,
      status: spec.status ?? LeaveStatus.PENDING,
      reason: spec.reason ?? null,
      requested_by_user_id: users[spec.requestedBy ?? spec.employee],
      created_at: at,
      updated_at: at,
    },
  });
  return id;
}
