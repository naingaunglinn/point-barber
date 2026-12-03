import { RoleStatus, ScopeType, branchRoom, userRoom } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { describe, expect, it } from 'vitest';

import {
  type AssignmentRow,
  type BranchAssignmentRow,
  GrantSet,
} from '../../../common/access/grant-set.js';
import { roomsFor } from './room-plan.js';

// add-realtime-gateway task 3.5 — `RoomPlanner.roomsFor` (API-RT-01 · P1-RULE-05 · D-ROLE-05): the rooms of
// each person of the fixture on Monday 05/Oct/2026. Scenarios of "Rooms are joined at connect from the read scope".
const { B1, B2, B3 } = FIXTURE_IDS.branches;
const ALL = [B1, B2, B3];
const TODAY = '2026-10-05';

const grant = (code: string, scope: ScopeType, branches: string[] = []): AssignmentRow => ({
  code,
  module: code.split('.')[0] ?? code,
  scope_type: scope,
  revoked_at: null,
  permission_archived_at: null,
  role_archived_at: null,
  role_status: RoleStatus.ACTIVE,
  branch_ids: branches,
});
const at = (branch_id: string, to: string | null = null): BranchAssignmentRow => ({
  branch_id,
  effective_from: '2026-09-01',
  effective_to: to,
});
const plan = (userId: string, assignments: AssignmentRow[], branches: BranchAssignmentRow[]) =>
  roomsFor(GrantSet.build({ assignments, branches }, TODAY), userId, ALL).sort();
const sorted = (...rooms: string[]) => [...rooms].sort();

describe('RoomPlanner.roomsFor', () => {
  it('A barber with no permission code: his own room and his branch', () => {
    expect(plan('aung', [], [at(B3)])).toStrictEqual(sorted(userRoom('aung'), branchRoom(B3)));
  });

  it('A branch manager: her user room and her branch', () => {
    const rows = [grant('sale.view', ScopeType.BRANCHES, [B3])];
    expect(plan('hnin', rows, [at(B3)])).toStrictEqual(sorted(userRoom('hnin'), branchRoom(B3)));
  });

  it('A manager of another branch is not in branch B3', () => {
    const rows = [grant('sale.view', ScopeType.BRANCHES, [B1])];
    expect(plan('zaw', rows, [at(B1)])).toStrictEqual(sorted(userRoom('zaw'), branchRoom(B1)));
  });

  it('The company admin: five rooms, every branch of the company and `company`', () => {
    const rows = [grant('settings.update', ScopeType.COMPANY)];
    expect(plan('kyawzin', rows, [at(B1), at(B2), at(B3)])).toStrictEqual(
      sorted(userRoom('kyawzin'), branchRoom(B1), branchRoom(B2), branchRoom(B3), 'company'),
    );
  });

  it('A grant covers a branch the person is not assigned to', () => {
    const rows = [grant('sale.view', ScopeType.BRANCHES, [B2])];
    expect(plan('htet', rows, [at(B1)])).toStrictEqual(
      sorted(userRoom('htet'), branchRoom(B1), branchRoom(B2)),
    );
  });

  it('An assignment that ended yesterday is not a room today, and one ending today still is', () => {
    expect(plan('htet', [], [at(B1), at(B2, '2026-10-04')])).toStrictEqual(
      sorted(userRoom('htet'), branchRoom(B1)),
    );
    expect(plan('htet', [], [at(B1), at(B2, '2026-10-05')])).toStrictEqual(
      sorted(userRoom('htet'), branchRoom(B1), branchRoom(B2)),
    );
  });
});
