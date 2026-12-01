import { Injectable } from '@nestjs/common';
import {
  ErrorCode,
  PUBLIC_BARBERS_MAX,
  type PublicBranch,
  type PublicBranchSummary,
  toMmtIso,
  todayMmt,
} from '@point/shared';

import { Clock } from '../../../../common/clock/clock.js';
import { ProblemException } from '../../../../common/http/problem.exception.js';
import { SettingsReader } from '../../settings/settings-reader.js';
import { SiteContentReader } from '../site-content-reader.js';
import { WebsiteCatalog, WebsiteDirectory } from '../website-ports.js';
import { PublicBarbersReader } from './public-barbers-reader.js';
import { PublicSummaries } from './public-summaries.js';

// P8.PUB.02 / 03 (P8-RULE-13 · P3-RULE-10 · FE-BR-01 – 06): the public branches and the branch page. A code
// matches in any letter case; an unknown, INACTIVE or non-public branch is 404 `not_found` — its booking
// link still works, because the public booking endpoints answer it, not this page.

@Injectable()
export class PublicBranchReader {
  constructor(
    private readonly directory: WebsiteDirectory,
    private readonly summaries: PublicSummaries,
    private readonly content: SiteContentReader,
    private readonly catalog: WebsiteCatalog,
    private readonly barbers: PublicBarbersReader,
    private readonly settings: SettingsReader,
    private readonly clock: Clock,
  ) {}

  async list(): Promise<{ items: PublicBranchSummary[]; server_time: string }> {
    const now = this.clock.now();
    const branches = await this.directory.publicBranches();
    return {
      items: await this.summaries.of(branches, todayMmt(now)),
      server_time: toMmtIso(now),
    };
  }

  async get(code: string): Promise<PublicBranch> {
    const now = this.clock.now();
    const today = todayMmt(now);
    const wanted = code.toUpperCase();
    const branch = (await this.directory.publicBranches()).find((row) => row.code === wanted);
    if (branch === undefined) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
    const [summary] = await this.summaries.of([branch], today);
    if (summary === undefined) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
    const prices = (await this.content.read()).show_prices;
    const [services, homeAvailable, fee, barbers] = await Promise.all([
      this.catalog.branchServices({ branch_id: branch.id, date: today, withPrices: prices }),
      this.catalog.homeAvailableAt({ branch_id: branch.id, date: today }),
      prices
        ? this.settings.effective(['home_service.transport_fee_amount'], branch.id)
        : Promise.resolve(undefined),
      this.barbers.list({ branch: branch.code, limit: PUBLIC_BARBERS_MAX }),
    ]);
    return {
      ...summary,
      email: branch.email,
      social_links: branch.social_links,
      services,
      home_service: {
        available: homeAvailable,
        ...(fee === undefined
          ? {}
          : { transport_fee_amount: fee['home_service.transport_fee_amount'] }),
      },
      prices_shown: prices,
      barbers,
      server_time: toMmtIso(now),
    };
  }
}
