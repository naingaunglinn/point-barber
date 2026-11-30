import { Injectable } from '@nestjs/common';
import { PUBLIC_BARBERS_DEFAULT, type PublicBarber, toMmtIso, todayMmt } from '@point/shared';

import { Clock } from '../../../../common/clock/clock.js';
import { SiteContentReader } from '../site-content-reader.js';
import { WebsiteDirectory, WebsiteShifts } from '../website-ports.js';
import { bookingUrlOf } from './public-summaries.js';

// P8.PUB.04 and `PublicBranch.barbers` (P8-RULE-13 · FE-HOME-05 · D-SCH-01 · owner PS2 = B): empty while
// `site.show_barbers` is off; otherwise the ACTIVE employees with `public_profile` and an open assignment to
// an ACTIVE public branch, ordered by `employee_code`. Each item is built member by member — no phone,
// e-mail, user id or note exists on the source rows (`WebsiteProfile`).

@Injectable()
export class PublicBarbersReader {
  constructor(
    private readonly content: SiteContentReader,
    private readonly directory: WebsiteDirectory,
    private readonly shifts: WebsiteShifts,
    private readonly clock: Clock,
  ) {}

  async list(query: {
    readonly branch?: string;
    readonly limit?: number;
  }): Promise<PublicBarber[]> {
    if (!(await this.content.read()).show_barbers) return [];
    const branchCode = query.branch?.toUpperCase();
    const [profiles, publicBranches] = await Promise.all([
      this.directory.activeProfiles(),
      this.directory.publicBranches(),
    ]);
    const publicCodes = new Set(publicBranches.map((branch) => branch.code));
    const candidates = profiles
      .filter((profile) => profile.public_profile)
      .map((profile) => ({
        profile,
        assigned: profile.branches.filter((branch) => publicCodes.has(branch.code)),
      }))
      .filter(
        ({ assigned }) =>
          assigned.length > 0 &&
          (branchCode === undefined || assigned.some((branch) => branch.code === branchCode)),
      )
      .slice(0, query.limit ?? PUBLIC_BARBERS_DEFAULT);
    const today = await this.shifts.branchesOf({
      employee_ids: candidates.map(({ profile }) => profile.employee_id),
      date: todayMmt(this.clock.now()),
    });
    return candidates.map(({ profile, assigned }) => {
      const worked = today.get(profile.employee_id) ?? [];
      const first = worked[0]?.code ?? assigned[0]?.code ?? '';
      return {
        id: profile.employee_id,
        name_mm: profile.name_mm,
        name_en: profile.name_en,
        photo_url: profile.photo_url,
        specialty_mm: profile.public_specialty_mm,
        specialty_en: profile.public_specialty_en,
        public_rating: profile.public_rating,
        today_branches: worked.map((branch) => ({
          code: branch.code,
          name_mm: branch.name_mm,
          name_en: branch.name_en,
          starts_at: toMmtIso(branch.starts_at),
          ends_at: toMmtIso(branch.ends_at),
        })),
        branches: assigned.map((branch) => ({
          code: branch.code,
          name_mm: branch.name_mm,
          name_en: branch.name_en,
        })),
        ...(branchCode === undefined
          ? {}
          : { today_here: worked.some((branch) => branch.code === branchCode) }),
        book_url: `${bookingUrlOf(first)}&barber=${profile.employee_id}`,
      };
    });
  }
}
