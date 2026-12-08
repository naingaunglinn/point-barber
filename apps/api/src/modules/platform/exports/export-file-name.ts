import { EXPORT_EXTENSIONS, type ExportFormat, ExportKind } from '@point/shared';

// The one file name of every export (add-data-export design D8 · P8-RULE-08 · D-PLT-15):
// `point-<key>-<from>_<to>.<ext>`, the dates Myanmar business dates `YYYY-MM-DD`. The same pattern is the
// "generated file name" exception of the `export.ready` event, so it holds only `a-z`, `0-9`, `_`, `-`, `.`.

export interface ExportRange {
  readonly from: string;
  readonly to: string;
}

const BUSINESS_DATE = /^\d{4}-\d{2}-\d{2}$/;
const KEY = /^[a-z0-9_]+$/;

/** A poster's file name key: the lower-case name of its kind code (P8-RULE-08 v1.5 · design D8 · owner EX3). */
const POSTER_KEYS: Partial<Record<ExportKind, string>> = {
  [ExportKind.BOOKING_QR_POSTER]: 'booking_qr_poster',
  [ExportKind.ATTENDANCE_QR_POSTER]: 'attendance_qr_poster',
};

/**
 * The range of a query's `from` / `to`: both when both are given; the one date twice when only one is; the
 * screen's default range when neither is and the screen has one; null otherwise (the file then carries the
 * business date of the request). A source's `rangeOf` calls this with its own members.
 */
export function rangeOfBounds(
  from: string | null | undefined,
  to: string | null | undefined,
  screenDefault: ExportRange | null = null,
): ExportRange | null {
  const first = from ?? null;
  const last = to ?? null;
  if (first !== null && last !== null) return { from: first, to: last };
  if (first !== null || last !== null) {
    const day = (first ?? last) as string;
    return { from: day, to: day };
  }
  return screenDefault;
}

export interface ExportFileNameInput {
  readonly kind: ExportKind;
  /** The key of a list or report; a poster uses the lower-case name of its `kind` (owner EX3). */
  readonly key?: string | null | undefined;
  readonly range: ExportRange | null;
  /** The business date of `exports.requested_at`, never read from the clock of the job. */
  readonly businessDate: string;
  readonly format: ExportFormat;
}

export function exportFileName(input: ExportFileNameInput): string {
  const key = POSTER_KEYS[input.kind] ?? input.key ?? '';
  if (!KEY.test(key)) throw new RangeError(`exportFileName: "${key}" is not a file name key`);
  const { from, to } = input.range ?? { from: input.businessDate, to: input.businessDate };
  for (const day of [from, to, input.businessDate]) {
    if (!BUSINESS_DATE.test(day))
      throw new RangeError(`exportFileName: "${day}" is not a business date`);
  }
  return `point-${key}-${from}_${to}.${EXPORT_EXTENSIONS[input.format]}`;
}
