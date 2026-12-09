import { Injectable } from '@nestjs/common';
import { ErrorCode, type ReportKey, type ReportResult, todayMmt } from '@point/shared';

import type { GrantSet } from '../../../common/access/grant-set.js';
import { Clock } from '../../../common/clock/clock.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { SettingsReader } from '../settings/settings-reader.js';
import { periodOfReport } from './report-period.js';
import { PrivateScope } from './report-private-scope.js';
import { ReportRegistry } from './report-registry.js';
import { ReportRunner } from './report-runner.js';
import { ReportScope } from './report-scope.js';

// One report request, whichever the report (add-reports-sales design D1): the route found in the registry (404
// `not_found` when the key is not registered), the query parsed (400), the scope resolved before anything is read
// (403 `out_of_scope`; a private report — ⑦ — through PrivateScope: 403 `company_scope_required`), the period resolved
// (400 · 422; ⑨ reads its look-ahead window from the settings only now), then the one snapshot of ReportRunner.
@Injectable()
export class ReportsService {
  constructor(
    private readonly registry: ReportRegistry,
    private readonly scopes: ReportScope,
    private readonly privateScopes: PrivateScope,
    private readonly settings: SettingsReader,
    private readonly runner: ReportRunner,
    private readonly clock: Clock,
  ) {}

  async answer(key: ReportKey, raw: unknown, grants: GrantSet): Promise<ReportResult> {
    const report = this.registry.get(key);
    if (report === undefined) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
    const prepared = report.prepare(raw);
    const scope =
      report.meta.level === 'private'
        ? await this.privateScopes.resolve(grants, report.meta.code)
        : await this.scopes.resolve(grants, report.meta.code, prepared.query.branch_id);
    const today = todayMmt(this.clock.now());
    const { period, months } = await periodOfReport(
      report.meta,
      prepared.query,
      this.settings,
      today,
    );
    return this.runner.run({
      key,
      prepared,
      period,
      months,
      scope,
      today,
      compare: report.meta.compare && prepared.query.compare === true,
    });
  }
}
