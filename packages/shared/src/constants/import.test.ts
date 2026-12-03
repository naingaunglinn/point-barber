import { describe, expect, it } from 'vitest';

import {
  IMPORT_ENTITY_TYPES,
  IMPORT_FILE_RETENTION_DAYS,
  IMPORT_INSERT_CHUNK,
  IMPORT_JOB_EXPIRE_SECONDS,
  IMPORT_MAX_CELL_CHARS,
  IMPORT_MAX_COLUMNS,
  IMPORT_MAX_ROWS,
  IMPORT_MAX_SCAN_ROWS,
  IMPORT_MAX_UNZIPPED_BYTES,
  IMPORT_PAGE_MAX,
  IMPORT_PHASES,
  IMPORT_PREVIEW_PAGE_MAX,
  IMPORT_PROCESSING,
  IMPORT_TX_TIMEOUT_MS,
  ImportSource,
} from './import.js';
import { ImportJobRowStatus, ImportJobStatus } from './status.js';

// add-data-import task 1.3 - the constants and their sources are pinned here.
describe('add-data-import - constants', () => {
  it('pins the bounds', () => {
    expect({
      IMPORT_MAX_ROWS,
      IMPORT_PAGE_MAX,
      IMPORT_PREVIEW_PAGE_MAX,
      IMPORT_FILE_RETENTION_DAYS,
      IMPORT_INSERT_CHUNK,
      IMPORT_TX_TIMEOUT_MS,
      IMPORT_JOB_EXPIRE_SECONDS,
      IMPORT_MAX_SCAN_ROWS,
      IMPORT_MAX_COLUMNS,
      IMPORT_MAX_CELL_CHARS,
      IMPORT_MAX_UNZIPPED_BYTES,
    }).toStrictEqual({
      IMPORT_MAX_ROWS: 10_000,
      IMPORT_PAGE_MAX: 100,
      IMPORT_PREVIEW_PAGE_MAX: 100,
      IMPORT_FILE_RETENTION_DAYS: 90,
      IMPORT_INSERT_CHUNK: 500,
      IMPORT_TX_TIMEOUT_MS: 600_000,
      IMPORT_JOB_EXPIRE_SECONDS: 3_600,
      IMPORT_MAX_SCAN_ROWS: 50_000,
      IMPORT_MAX_COLUMNS: 100,
      IMPORT_MAX_CELL_CHARS: 5_000,
      IMPORT_MAX_UNZIPPED_BYTES: 250_000_000,
    });
  });

  it('pins the codes', () => {
    expect(Object.values(ImportJobStatus).sort()).toStrictEqual([0, 1, 2, 3, 4]);
    expect(Object.values(ImportJobRowStatus).sort()).toStrictEqual([1, 2, 3, 4, 5]);
    expect(ImportSource).toStrictEqual({ FRESHA_EXPORT: 1, TEMPLATE: 2 });
    expect(IMPORT_ENTITY_TYPES).toHaveLength(7);
    expect(IMPORT_PHASES).toStrictEqual(['validate', 'confirm']);
    expect(IMPORT_PROCESSING).toStrictEqual(['validating', 'confirming']);
  });
});
