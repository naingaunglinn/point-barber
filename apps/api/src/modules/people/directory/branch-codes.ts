import { Injectable } from '@nestjs/common';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { BranchCodesRepository } from '../repositories/branch-codes.repository.js';

// What other modules may ask about a branch's code — the receipt-number prefix (D-PAY-06 ·
// add-walkin-visit-checkout design D6).
@Injectable()
export class BranchCodes {
  constructor(private readonly repository: BranchCodesRepository) {}

  async codeOf(db: Tx, branchId: string): Promise<string> {
    const code = await this.repository.codeOf(db, branchId);
    if (code === null) throw new Error(`branch ${branchId} does not exist`);
    return code;
  }

  /**
   * The code of each id that is a branch, by id; an id that is none is absent from the map
   * (add-service-catalogue design D2 / D10: the branch sale write names an unknown branch, the site event tags).
   */
  async codesOf(db: Tx, ids: readonly string[]): Promise<ReadonlyMap<string, string>> {
    const wanted = [...new Set(ids)];
    if (wanted.length === 0) return new Map();
    return new Map((await this.repository.codesOf(db, wanted)).map((row) => [row.id, row.code]));
  }

  /** True when every id is a branch (add-discount-codes design D3: the branch set of a code). */
  async allExist(db: Tx, ids: readonly string[]): Promise<boolean> {
    const wanted = [...new Set(ids)];
    return (
      wanted.length === 0 || (await this.repository.existing(db, wanted)).length === wanted.length
    );
  }

  /** Every branch id, ordered by code (add-service-catalogue task 6.4: the rooms of a company-wide catalogue event). */
  allIds(db: Tx): Promise<string[]> {
    return this.repository.allIds(db);
  }
}
