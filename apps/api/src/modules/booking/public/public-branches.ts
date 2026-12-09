import { Injectable } from '@nestjs/common';
import { BranchStatus, ErrorCode, type PublicBookingBranch } from '@point/shared';

import { ProblemException } from '../../../common/http/problem.exception.js';
import { PeopleDirectory } from '../../people/index.js';
import { type WebsiteBranch, WebsiteDirectory } from '../../platform/index.js';

/** An ACTIVE branch the public booking endpoints serve, with the members of `PublicBranch` (OpenAPI Part 3). */
export interface ResolvedBranch {
  readonly id: string;
  readonly branch: PublicBookingBranch;
}

// P3-RULE-10 · P3.PUB.01 – 06 (add-public-booking-modal design D1): a branch code matches in any letter case against
// the ACTIVE branches; `is_public` is ignored (a hidden branch is still served — its QR poster links to it); an
// unknown or INACTIVE code is 404 `not_found`, the same answer for both. Names and address come from the website
// directory (ACTIVE branches), the phone from the branch summary.
@Injectable()
export class PublicBranches {
  constructor(
    private readonly website: WebsiteDirectory,
    private readonly people: PeopleDirectory,
  ) {}

  async resolve(code: string): Promise<ResolvedBranch> {
    const wanted = code.toUpperCase();
    const found = (await this.website.branchesForWebsite()).find(
      (branch) => branch.code.toUpperCase() === wanted,
    );
    if (found === undefined) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
    return this.describe(found);
  }

  /** The same fields of a branch by id — a stored booking's branch (P3.PUB.06 – 07); 404 when it is no longer ACTIVE. */
  async of(id: string): Promise<ResolvedBranch> {
    const [found] = await this.website.branchesForWebsite([id]);
    if (found === undefined) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
    return this.describe(found);
  }

  private async describe(found: WebsiteBranch): Promise<ResolvedBranch> {
    const [summary] = await this.people.branchSummaries([found.id], {
      status: BranchStatus.ACTIVE,
    });
    if (summary === undefined) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
    return {
      id: found.id,
      branch: {
        code: found.code,
        name_mm: found.name_mm,
        name_en: found.name_en,
        address_mm: found.address_mm,
        address_en: found.address_en,
        phone: summary.phone,
        map_url: found.map_url,
      },
    };
  }
}
