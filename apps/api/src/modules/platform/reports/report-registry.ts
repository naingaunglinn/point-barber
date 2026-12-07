import { Injectable } from '@nestjs/common';
import { ErrorCode, type ReportCommonQuery, type ReportKey } from '@point/shared';

import { ProblemException } from '../../../common/http/problem.exception.js';
import { toFieldErrors } from '../../../common/http/zod-issues.js';
import type {
  PreparedReport,
  RegisteredReport,
  ReportContext,
  ReportDefinition,
} from './report-definition.js';

// The reports registered at module start (add-reports-sales design D1 · reading 4): the catalogue lists only
// these, and the route of a key that is not registered answers 404 `not_found`.
@Injectable()
export class ReportRegistry {
  private readonly reports = new Map<ReportKey, RegisteredReport>();

  /** Registers one report; a second registration of the same key is a programming error. */
  register<Q extends ReportCommonQuery>(definition: ReportDefinition<Q>): void {
    if (this.reports.has(definition.key)) {
      throw new Error(`ReportRegistry: ${definition.key} is already registered`);
    }
    this.reports.set(definition.key, {
      meta: {
        key: definition.key,
        number: definition.number,
        code: definition.code,
        level: definition.level,
        monthly: definition.monthly,
        compare: definition.compare,
        filters: definition.filters,
        details: definition.details,
        defaultDetail: definition.defaultDetail,
        defaultPreset: definition.defaultPreset ?? 'this_month',
        futureDays: definition.futureDays,
      },
      prepare: (raw): PreparedReport => {
        const parsed = definition.querySchema.safeParse(raw);
        if (!parsed.success) {
          throw new ProblemException(ErrorCode.VALIDATION, 400, {
            errors: toFieldErrors(parsed.error.issues),
          });
        }
        const query = parsed.data;
        const own = new Set(definition.filters);
        const withQuery = (ctx: ReportContext<ReportCommonQuery>): ReportContext<Q> => ({
          ...ctx,
          query,
        });
        return {
          query,
          filters: Object.fromEntries(
            Object.entries(query).filter(([name, value]) => own.has(name) && value !== undefined),
          ),
          detail: query.detail ?? definition.defaultDetail,
          run: (ctx) => definition.run(withQuery(ctx)),
          summary: (ctx) => definition.summary(withQuery(ctx)),
        };
      },
    });
  }

  get(key: ReportKey): RegisteredReport | undefined {
    return this.reports.get(key);
  }

  /** The registered reports in AD-RPT-04 order (①, ②, …). */
  all(): RegisteredReport[] {
    return [...this.reports.values()].sort((a, b) => a.meta.number - b.meta.number);
  }
}
