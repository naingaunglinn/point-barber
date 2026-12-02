import {
  type BusinessDate,
  changePercent,
  datesInRange,
  type Metric,
  plusDays,
  type ReportPeriod,
} from '@point/shared';

// The previous period and the change percent of the Compare switch (add-reports-sales design D4 · RS4 ★ ·
// #65 DS11). Exported from `platform/index.ts` so the dashboard tiles round the same way (risk R8).

export interface PreviousPeriod extends ReportPeriod {
  readonly previous_from: BusinessDate;
  readonly previous_to: BusinessDate;
}

const HUNDREDTHS = 100;
const scaled = (value: number): bigint => BigInt(Math.round(value * HUNDREDTHS));

export const Comparison = {
  /** The n dates before `from`, n = the dates of the period: 05/Oct – 05/Oct → 04/Oct – 04/Oct. */
  previousPeriod(period: ReportPeriod): ReportPeriod {
    const days = datesInRange(period.from, period.to);
    return { from: plusDays(period.from, -days), to: plusDays(period.from, -1) };
  },

  /**
   * `(current − previous) ÷ previous × 100`, 2 decimals half up; null when the previous value is 0 or null
   * (or the current one is). A value of at most two decimals (a percent metric) is scaled to hundredths first.
   */
  changePercent(current: number | null, previous: number | null): number | null {
    if (current === null || previous === null) return null;
    return changePercent(scaled(current), scaled(previous));
  },

  /** The `comparison` member of a summary metric. */
  metric(current: Metric, previous: Metric | undefined, period: ReportPeriod): Metric {
    const before = previous?.value ?? null;
    return {
      ...current,
      comparison: {
        previous_value: before,
        change_percent: Comparison.changePercent(current.value, before),
        previous_from: period.from,
        previous_to: period.to,
      },
    };
  },
};
