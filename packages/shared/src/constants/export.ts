// The export bounds and kinds of Part 8 (add-data-export design D3 / D6 · P8-RULE-08 · ADR-015 decision 5).

/** CSV / XLSX up to this many rows are answered at once and stored nowhere (owner F3, P8-RULE-08). */
export const EXPORT_SYNC_MAX_ROWS = 5000;

/** More rows than this is 422 `export_too_large` (owner F3, P8-RULE-08; ADR-015 decision 5). */
export const EXPORT_MAX_ROWS = 50_000;

/** A PDF holds the summary and this many detail rows (P8-RULE-08; ADR-013 decision 7). */
export const EXPORT_PDF_DETAIL_ROWS = 1000;

/** Rows read per query page: an implementer bound of CG-PERF-02, not a request parameter (design D3). */
export const EXPORT_PAGE_ROWS = 500;

/** The most rows of *My exports* one read returns (CG-PERF-02 · API-LIM; design D6). */
export const EXPORT_LIST_MAX = 100;

/** pg-boss keeps an `export.run` job this long, so a retry finds its state (ADR-002 · design D4). */
export const EXPORT_JOB_KEEP_HOURS = 48;

// The codes of `exports.kind` / `format` / `size` (DB Part 8 v1.3 CHECKs · API Part 8 v1.5 P8-RULE-08
// `x-enum-varnames` · owner answer of 03/Dec/2026: numbers on the wire as the DB stores them, D-DB-03 ·
// API-DATA-04; append-only). Code compares with these names, never with a bare number; the screens take
// the labels from the language files.

/** `exports.kind`. */
export const ExportKind = {
  REPORT: 1,
  LIST: 2,
  BOOKING_QR_POSTER: 3,
  ATTENDANCE_QR_POSTER: 4,
} as const;
export type ExportKind = (typeof ExportKind)[keyof typeof ExportKind];

/** The kinds that are a poster: no `key`, a `branch_id` and a `size`, PDF only. */
export const EXPORT_POSTER_KINDS: readonly ExportKind[] = [
  ExportKind.BOOKING_QR_POSTER,
  ExportKind.ATTENDANCE_QR_POSTER,
];

export const isPosterKind = (kind: ExportKind): boolean => EXPORT_POSTER_KINDS.includes(kind);

/** `exports.format`. */
export const ExportFormat = { CSV: 1, XLSX: 2, PDF: 3 } as const;
export type ExportFormat = (typeof ExportFormat)[keyof typeof ExportFormat];

/** `exports.size`: the page of a poster. */
export const ExportSize = { A5: 1, A6: 2 } as const;
export type ExportSize = (typeof ExportSize)[keyof typeof ExportSize];

/** The file name extension of each format: the text stays `csv`, `xlsx`, `pdf` (P8-RULE-08 · design D8). */
export const EXPORT_EXTENSIONS: Readonly<Record<ExportFormat, string>> = {
  [ExportFormat.CSV]: 'csv',
  [ExportFormat.XLSX]: 'xlsx',
  [ExportFormat.PDF]: 'pdf',
};

/** The statuses `export.ready` announces (the job ended). */
export const EXPORT_READY_STATUSES = ['completed', 'failed'] as const;

export const EXPORT_STATUSES = ['queued', 'running', 'completed', 'failed'] as const;
