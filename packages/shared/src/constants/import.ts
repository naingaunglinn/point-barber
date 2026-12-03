// The data-import bounds and codes of Part 8 (add-data-import design D1 / D2 / D4 / D6 · P8-RULE-07 · D-DAT-01).
// The status codes of the job and its rows are `ImportJobStatus` and `ImportJobRowStatus` in status.ts.

/** Most data rows of one file; more is a FAILED job `import_too_many_rows` (owner F5 · P8-RULE-07 · D-DAT-01). */
export const IMPORT_MAX_ROWS = 10_000;

/** The most jobs one list page returns (CG-PERF-02 · API-LIM; implementer bound). */
export const IMPORT_PAGE_MAX = 100;

/** The most rows one preview page returns (CG-PERF-02 · API-LIM; implementer bound). */
export const IMPORT_PREVIEW_PAGE_MAX = 100;

/** An import file is deleted with its rows this many days after upload (owner retention answer 26/Nov/2026 · P8-RULE-03). */
export const IMPORT_FILE_RETENTION_DAYS = 90;

/** Staging rows are inserted in chunks of this size (CG-PERF-02; implementer bound). */
export const IMPORT_INSERT_CHUNK = 500;

/** The transaction bound of a confirm in milliseconds, 10 minutes (design D6; implementer bound). */
export const IMPORT_TX_TIMEOUT_MS = 600_000;

/** The `import.run` job may run this long before pg-boss expires it, 1 hour (design D6; implementer bound). */
export const IMPORT_JOB_EXPIRE_SECONDS = 3_600;

/** Physical rows scanned in a file, blank rows included (design D2; implementer bound). */
export const IMPORT_MAX_SCAN_ROWS = 50_000;

/** Columns allowed in the header row (design D2; implementer bound). */
export const IMPORT_MAX_COLUMNS = 100;

/** Characters allowed in one cell (design D2; implementer bound). */
export const IMPORT_MAX_CELL_CHARS = 5_000;

/** Bytes an XLSX may take when unzipped (design D2; implementer bound). */
export const IMPORT_MAX_UNZIPPED_BYTES = 250_000_000;

/** `import_jobs.source` (OpenAPI Part 8 `ImportJob.source`). */
export const ImportSource = { FRESHA_EXPORT: 1, TEMPLATE: 2 } as const;

/** The seven master-data kinds a job may import (owner F5 · P8-RULE-07). */
export const IMPORT_ENTITY_TYPES = [
  'customers',
  'service_categories',
  'services',
  'product_categories',
  'products',
  'suppliers',
  'employees',
] as const;
export type ImportEntityType = (typeof IMPORT_ENTITY_TYPES)[number];

/** The phases of the `import.run` job (P8.IMP.06 / 09). */
export const IMPORT_PHASES = ['validate', 'confirm'] as const;
export type ImportPhase = (typeof IMPORT_PHASES)[number];

/** `ImportJob.processing`: the phase in progress, as the wire names it (OpenAPI Part 8). */
export const IMPORT_PROCESSING = ['validating', 'confirming'] as const;
