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

export const EXPORT_KINDS = [
  'report',
  'list',
  'booking_qr_poster',
  'attendance_qr_poster',
] as const;
export type ExportKind = (typeof EXPORT_KINDS)[number];

/** The kinds that are a poster: no `key`, a `branch_id` and a `size`, PDF only. */
export const EXPORT_POSTER_KINDS = ['booking_qr_poster', 'attendance_qr_poster'] as const;

export const EXPORT_FORMATS = ['csv', 'xlsx', 'pdf'] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];

export const EXPORT_POSTER_SIZES = ['A5', 'A6'] as const;

/** The file name extension of each format (P8-RULE-08). */
export const EXPORT_EXTENSIONS: Record<ExportFormat, string> = {
  csv: 'csv',
  xlsx: 'xlsx',
  pdf: 'pdf',
};

/** The statuses `export.ready` announces (the job ended). */
export const EXPORT_READY_STATUSES = ['completed', 'failed'] as const;

export const EXPORT_STATUSES = ['queued', 'running', 'completed', 'failed'] as const;
