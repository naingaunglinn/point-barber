import {
  ErrorCode,
  type ReportCommonQuery,
  type ReportPeriod,
  resolveReportPeriod,
} from '@point/shared';

import { ProblemException } from '../../../common/http/problem.exception.js';
import type { SettingsReader } from '../settings/settings-reader.js';
import type { ReportMeta } from './report-definition.js';

/**
 * The period of a report request (design D2 of add-reports-sales): the screen's `from` / `to` or its preset,
 * snapped to months for a monthly report, inside the 366 days and `to ≤ today` (+ the look-ahead window of ⑨).
 * 422 `range_too_long` (with `context.max_days`), 422 `date_in_future`, 400 `validation` — the same answers
 * for the screen and for the export of the report.
 */
export async function periodOfReport(
  meta: Pick<ReportMeta, 'monthly' | 'defaultPreset' | 'futureDays'>,
  query: ReportCommonQuery,
  settings: SettingsReader,
  today: string,
): Promise<{ period: ReportPeriod; months: readonly string[] }> {
  const resolved = resolveReportPeriod(
    query,
    {
      monthly: meta.monthly,
      preset: meta.defaultPreset,
      futureDays: (await meta.futureDays?.(settings)) ?? 0,
    },
    today,
  );
  if (resolved.ok) return { period: resolved.period, months: resolved.months };
  if (resolved.code === 'range_too_long') {
    throw new ProblemException(ErrorCode.RANGE_TOO_LONG, 422, {
      context: { max_days: resolved.maxDays },
    });
  }
  if (resolved.code === 'date_in_future') {
    throw new ProblemException(ErrorCode.DATE_IN_FUTURE, 422);
  }
  throw new ProblemException(ErrorCode.VALIDATION, 400, {
    errors: [{ field: 'from', code: 'invalid_value' }],
  });
}
