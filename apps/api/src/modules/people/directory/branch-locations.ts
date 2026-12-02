import { Injectable } from '@nestjs/common';

import type { Tx } from '../../../common/database/transaction-runner.js';
import {
  type BranchLocationRow,
  BranchLocationsRepository,
} from '../repositories/branch-locations.repository.js';

// Where a branch is and how far a clock-in may be from it (P5-RULE-13 · add-attendance-clock design D1 —
// the design names it `Branches.location`; `Branches` is people's own write service, so the read is a
// separate class in the directory). A branch without coordinates answers `latitude` / `longitude` null.
export type BranchLocation = BranchLocationRow;

@Injectable()
export class BranchLocations {
  constructor(private readonly repository: BranchLocationsRepository) {}

  /** The branch's position, or null for an id that is no branch. */
  async location(db: Tx, branchId: string): Promise<BranchLocation | null> {
    return (await this.repository.ofBranches(db, [branchId]))[0] ?? null;
  }

  /** The positions of the branches among `branchIds`, by id. */
  async locations(db: Tx, branchIds: readonly string[]): Promise<BranchLocation[]> {
    return this.repository.ofBranches(db, [...new Set(branchIds)]);
  }
}
