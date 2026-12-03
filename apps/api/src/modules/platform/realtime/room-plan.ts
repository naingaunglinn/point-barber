import { Injectable } from '@nestjs/common';
import { COMPANY_ROOM, type Room, branchRoom, todayMmt, userRoom } from '@point/shared';

import { GrantSet } from '../../../common/access/grant-set.js';
import { Clock } from '../../../common/clock/clock.js';
import { RegisteredGrantSource } from '../settings/ports.js';
import { RealtimeDirectory } from './ports.js';

// The rooms of a socket (API-RT-01 · P1-RULE-05 · D-ROLE-05 · add-realtime-gateway design D7): `user:<id>`,
// `branch:<id>` for every branch of the read scope, `company` only when the read scope is the whole company.
// The grants are built by the code path `/me` and the access guard use, never a second implementation.

/** The rooms of a caller — pure. `allBranchIds` is every branch of the company, for a company-wide read scope. */
export function roomsFor(
  grants: GrantSet,
  userId: string,
  allBranchIds: readonly string[],
): Room[] {
  const { readScope } = grants;
  const branches = readScope.all ? allBranchIds : [...readScope.branchIds];
  return [
    userRoom(userId),
    ...[...new Set(branches)].map(branchRoom),
    ...(readScope.all ? [COMPANY_ROOM as Room] : []),
  ];
}

@Injectable()
export class RoomPlanner {
  constructor(
    private readonly grantSource: RegisteredGrantSource,
    private readonly directory: RealtimeDirectory,
    private readonly clock: Clock,
  ) {}

  roomsFor(grants: GrantSet, userId: string, allBranchIds: readonly string[]): Room[] {
    return roomsFor(grants, userId, allBranchIds);
  }

  /** Reads the grants of the employee as of today (Myanmar date) and plans the rooms; nothing is cached. */
  async planFor(userId: string, employeeId: string): Promise<Room[]> {
    const grants = GrantSet.build(
      await this.grantSource.rowsFor(employeeId),
      todayMmt(this.clock.now()),
    );
    return roomsFor(
      grants,
      userId,
      grants.readScope.all ? await this.directory.allBranchIds() : [],
    );
  }
}
