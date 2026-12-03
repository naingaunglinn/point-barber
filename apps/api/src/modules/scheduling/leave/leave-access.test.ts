import { LeaveStatus, ScopeType } from '@point/shared';
import { describe, expect, it } from 'vitest';

import { GrantSet } from '../../../common/access/grant-set.js';
import { OrSelfResolvers, TargetResolvers } from '../../../common/access/resolvers.js';
import type { Clock } from '../../../common/clock/clock.js';
import type { PrismaService } from '../../../common/database/prisma.service.js';
import { RequestContext } from '../../../common/http/request-context.js';
import type { PeopleDirectory } from '../../people/index.js';
import type { LeaveDetailRow, LeavesRepository } from '../repositories/leaves.repository.js';
import {
  LEAVE_PARTIES,
  LEAVE_ROUTES,
  LeaveAccess,
  cancelDecision,
  cancelDeclaration,
} from './leave-access.js';

// add-leave-requests task 2.2 — the target loader of the leave routes, the orSelf resolver `leave.parties` and
// the cancel-policy table (design D1 · D3 · API-PERM-02 · P2.LV.04 – 09 · Part 2 §16 #3).

const B3 = '0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e03';
const B1 = '0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e01';
const LEAVE = '0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e20';
const KO_AUNG = '0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e04';
const KO_AUNG_USER = '0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5f04';
const MA_HNIN = '0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e02';
const MA_HNIN_USER = '0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5f02';
const KO_MIN_USER = '0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5f05';

const row = (members: Partial<LeaveDetailRow> = {}): LeaveDetailRow => ({
  id: LEAVE,
  employee_id: KO_AUNG,
  leave_type_id: '0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e40',
  start_date: '2026-10-08',
  end_date: '2026-10-08',
  day_portion: 1,
  status: LeaveStatus.PENDING,
  reason: null,
  requested_by_user_id: KO_AUNG_USER,
  decided_by_user_id: null,
  decided_at: null,
  decision_note: null,
  cancelled_by_user_id: null,
  cancelled_at: null,
  created_at: new Date('2026-10-05T09:00:00+06:30'),
  updated_at: new Date('2026-10-05T09:00:00+06:30'),
  type_name_mm: 'လစာရခွင့်',
  type_name_en: 'Paid leave',
  type_is_paid: true,
  ...members,
});

function accessFor(leave: LeaveDetailRow | null, branches: string[] = [B3]) {
  const targets = new TargetResolvers();
  const orSelf = new OrSelfResolvers();
  const access = new LeaveAccess(
    {} as unknown as PrismaService,
    { findById: async () => leave } as unknown as LeavesRepository,
    { activeBranchIds: async () => branches } as unknown as PeopleDirectory,
    { now: () => new Date('2026-10-05T10:00:00+06:30') } as unknown as Clock,
  );
  access.register(targets, orSelf);
  return { access, targets, orSelf };
}

describe('add-leave-requests · leave · the target loader (task 2.2 · D1)', () => {
  it('is registered for the five routes that name a leave, and not for the cancel route', () => {
    expect(LEAVE_ROUTES).toStrictEqual([
      'GET /v1/leaves/:id',
      'PATCH /v1/leaves/:id',
      'GET /v1/leaves/:id/affected-bookings',
      'POST /v1/leaves/:id/approve',
      'POST /v1/leaves/:id/reject',
    ]);
    const { targets } = accessFor(row());
    for (const key of LEAVE_ROUTES) expect(() => targets.get(key)).not.toThrow();
    expect(() => targets.get('POST /v1/leaves/:id/cancel')).toThrow();
  });

  it('answers the branches of the assignments active today, match any, and the fields the parties read', async () => {
    const { access } = accessFor(row(), [B3, B1]);
    await expect(access.target(LEAVE)).resolves.toStrictEqual({
      branch_ids: [B3, B1],
      match: 'any',
      employee_id: KO_AUNG,
      requested_by_user_id: KO_AUNG_USER,
    });
  });

  it('an employee with no active assignment has an empty set (company scope only)', async () => {
    await expect(accessFor(row(), []).access.target(LEAVE)).resolves.toMatchObject({
      branch_ids: [],
    });
  });

  it('an unknown leave and an id that is no UUID are a missing target', async () => {
    await expect(accessFor(null).access.target(LEAVE)).resolves.toBeNull();
    await expect(accessFor(row()).access.target('not-a-uuid')).resolves.toBeNull();
  });
});

describe('add-leave-requests · leave · the orSelf resolver leave.parties (task 2.2 · D2)', () => {
  const parts = (id: string) => ({ body: {}, query: {}, params: { id } });
  const caller = (userId: string, employeeId: string) => ({ userId, employeeId });

  it('the leave’s employee is a party, and so is the user who requested it', async () => {
    const { orSelf } = accessFor(row({ requested_by_user_id: MA_HNIN_USER }));
    const resolve = orSelf.get(LEAVE_PARTIES);
    await expect(resolve(parts(LEAVE), caller(KO_AUNG_USER, KO_AUNG))).resolves.toBe(true);
    await expect(resolve(parts(LEAVE), caller(MA_HNIN_USER, MA_HNIN))).resolves.toBe(true);
  });

  it('a colleague is not, and neither is an unknown leave or a bad id', async () => {
    const { orSelf } = accessFor(row());
    const resolve = orSelf.get(LEAVE_PARTIES);
    await expect(resolve(parts(LEAVE), caller(KO_MIN_USER, MA_HNIN))).resolves.toBe(false);
    await expect(resolve(parts('x'), caller(KO_AUNG_USER, KO_AUNG))).resolves.toBe(false);
    const missing = accessFor(null).orSelf.get(LEAVE_PARTIES);
    await expect(missing(parts(LEAVE), caller(KO_AUNG_USER, KO_AUNG))).resolves.toBe(false);
  });
});

// The cancel-policy table: status × caller. "Party" = requester or employee; the holder's scope is B3, the
// employee's branch (Ma Hnin); `other` holds nothing.
describe('add-leave-requests · leave · the cancel policy leave.cancel (task 2.2 · D3)', () => {
  const grant = (code: string, branches: string[]) => ({
    code,
    module: 'leave',
    scope_type: ScopeType.BRANCHES,
    revoked_at: null,
    permission_archived_at: null,
    role_archived_at: null,
    role_status: 1,
    branch_ids: branches,
  });
  const grantsOf = (...codes: string[]) =>
    GrantSet.build(
      { assignments: codes.map((code) => grant(code, [B3])), branches: [] },
      '2026-10-05',
    );
  const NONE = grantsOf();
  const DELETE = grantsOf('leave.delete');
  const APPROVE = grantsOf('leave.approve');
  const subject = (status: number, party: boolean, branches = [B3]) => ({
    status,
    branch_ids: branches,
    party,
  });
  const outcome = (status: number, party: boolean, grants: GrantSet, branches = [B3]) => {
    const decision = cancelDecision(subject(status, party, branches), grants);
    return decision.allow
      ? 'allow'
      : `${decision.status} ${decision.code} ${decision.required ?? ''}`.trim();
  };

  it('names leave.approve for APPROVED and leave.delete with the parties for every other status', () => {
    expect(cancelDeclaration(LeaveStatus.APPROVED)).toMatchObject({ code: 'leave.approve' });
    expect(cancelDeclaration(LeaveStatus.APPROVED).orSelf).toBeUndefined();
    for (const status of [LeaveStatus.PENDING, LeaveStatus.REJECTED, LeaveStatus.CANCELLED])
      expect(cancelDeclaration(status)).toMatchObject({
        code: 'leave.delete',
        orSelf: LEAVE_PARTIES,
      });
  });

  it('PENDING: the requester or the employee, a leave.delete holder in scope; nobody else', () => {
    expect(outcome(LeaveStatus.PENDING, true, NONE)).toBe('allow');
    expect(outcome(LeaveStatus.PENDING, false, DELETE)).toBe('allow');
    expect(outcome(LeaveStatus.PENDING, false, NONE)).toBe('403 forbidden leave.delete');
    expect(outcome(LeaveStatus.PENDING, false, DELETE, [B1])).toBe('403 forbidden leave.delete');
  });

  it('APPROVED: only a leave.approve holder in scope — the employee gets 403 naming leave.approve', () => {
    expect(outcome(LeaveStatus.APPROVED, true, NONE)).toBe('403 forbidden leave.approve');
    expect(outcome(LeaveStatus.APPROVED, true, DELETE)).toBe('403 forbidden leave.approve');
    expect(outcome(LeaveStatus.APPROVED, false, APPROVE)).toBe('allow');
    expect(outcome(LeaveStatus.APPROVED, false, APPROVE, [B1])).toBe('403 forbidden leave.approve');
  });

  it('REJECTED and CANCELLED: a party and a leave.delete holder reach the state answer; others are refused', () => {
    for (const status of [LeaveStatus.REJECTED, LeaveStatus.CANCELLED]) {
      expect(outcome(status, true, NONE)).toBe('allow');
      expect(outcome(status, false, DELETE)).toBe('allow');
      expect(outcome(status, false, NONE)).toBe('403 forbidden leave.delete');
    }
  });

  it('a leave that does not exist: a holder gets 404, a caller without the code 403', () => {
    expect(cancelDecision(null, DELETE)).toMatchObject({ allow: false, status: 404 });
    expect(cancelDecision(null, NONE)).toMatchObject({ allow: false, status: 403 });
  });

  it('the policy raises the refusal as the guard does, and allows a party', async () => {
    const { access } = accessFor(row());
    const run = (userId: string, employeeId: string, grants: GrantSet) =>
      RequestContext.run(
        { request_id: 'r', user_id: userId, employee_id: employeeId, grants },
        () => access.cancelPolicy(LEAVE),
      );
    await expect(run(KO_AUNG_USER, KO_AUNG, NONE)).resolves.toBeUndefined();
    await expect(run(KO_MIN_USER, MA_HNIN, NONE)).rejects.toMatchObject({
      status: 403,
      code: 'forbidden',
      options: { context: { required: 'leave.delete' } },
    });
  });
});
