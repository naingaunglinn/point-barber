import { Injectable } from '@nestjs/common';
import { PUBLIC_CLOSURE_DAYS_AHEAD, type PublicBranchSummary, plusDays } from '@point/shared';

import { BranchClosuresRepository } from '../../repositories/branch-closures.repository.js';
import { OpeningHours } from '../opening-hours.js';
import type { WebsitePublicBranch } from '../website-ports.js';

// `PublicBranchSummary` of the public branches (P8.PUB.01 / 02 · P8-RULE-13): each branch's hours (empty
// when not set), its closures that are current or start within 60 days, and its booking link. The
// members are listed one by one, so no column added to `branches` later reaches a visitor (API-PUB-02).

/** The booking link of a branch (P8.PUB.01 · FE-IA-07). */
export const bookingUrlOf = (code: string): string => `/book?branch=${code}`;

@Injectable()
export class PublicSummaries {
  constructor(
    private readonly hours: OpeningHours,
    private readonly closures: BranchClosuresRepository,
  ) {}

  /** The summaries of `branches` (any order kept) on business date `today`. */
  async of(
    branches: readonly WebsitePublicBranch[],
    today: string,
  ): Promise<PublicBranchSummary[]> {
    if (branches.length === 0) return [];
    const closures = await this.closures.touching(
      branches.map((branch) => branch.id),
      today,
      plusDays(today, PUBLIC_CLOSURE_DAYS_AHEAD),
    );
    return Promise.all(
      branches.map(async (branch) => ({
        code: branch.code,
        name_mm: branch.name_mm,
        name_en: branch.name_en,
        address_mm: branch.address_mm,
        address_en: branch.address_en,
        phone: branch.phone,
        map_url: branch.map_url,
        latitude: branch.latitude,
        longitude: branch.longitude,
        hours: await this.hours.ofBranch(branch.id),
        closures: closures
          .filter((closure) => closure.branch_id === branch.id)
          .map((closure) => ({
            start_date: closure.start_date,
            end_date: closure.end_date,
            notice_mm: closure.notice_mm,
            notice_en: closure.notice_en,
          })),
        booking_url: bookingUrlOf(branch.code),
      })),
    );
  }
}
