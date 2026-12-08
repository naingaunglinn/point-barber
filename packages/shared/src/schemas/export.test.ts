import { describe, expect, it } from 'vitest';

import {
  EXPORT_MAX_ROWS,
  EXPORT_PAGE_ROWS,
  EXPORT_SYNC_MAX_ROWS,
  ExportFormat,
  ExportKind,
  ExportSize,
} from '../constants/export.js';
import { exportCreateSchema, exportSchema } from './export.js';

// add-data-export task 1.3 — spec "Only registered kinds, keys and formats are accepted" (P8.EXP.01 ·
// P8-RULE-08 · API-ERR-03): the shape of the body. Whether a key is registered is the service's 400. `kind`,
// `format` and `size` are numeric codes (API Part 8 v1.5 · DB Part 8 v1.3, owner answer of 03/Dec/2026).

const B3 = '0190a000-0000-7000-8000-0000000000b3';

function issuesOf(value: unknown) {
  const result = exportCreateSchema.safeParse(value);
  if (result.success) throw new Error(`expected a failure for ${JSON.stringify(value)}`);
  return result.error.issues.map((issue) => ({ code: issue.code, path: issue.path.join('.') }));
}

describe('add-data-export · constants', () => {
  it('holds the bounds of P8-RULE-08', () => {
    expect([EXPORT_SYNC_MAX_ROWS, EXPORT_MAX_ROWS, EXPORT_PAGE_ROWS]).toStrictEqual([
      5000, 50_000, 500,
    ]);
  });

  it('holds the codes of the exports CHECKs (DB Part 8 v1.3)', () => {
    expect(ExportKind).toStrictEqual({
      REPORT: 1,
      LIST: 2,
      BOOKING_QR_POSTER: 3,
      ATTENDANCE_QR_POSTER: 4,
    });
    expect(ExportFormat).toStrictEqual({ CSV: 1, XLSX: 2, PDF: 3 });
    expect(ExportSize).toStrictEqual({ A5: 1, A6: 2 });
  });
});

describe('add-data-export · ExportCreate', () => {
  it('accepts a list with a key and each of the three formats', () => {
    for (const format of [ExportFormat.CSV, ExportFormat.XLSX, ExportFormat.PDF]) {
      expect(
        exportCreateSchema.safeParse({ kind: ExportKind.LIST, key: 'customers', format }).success,
      ).toBe(true);
    }
  });

  it('accepts a report with a query and a language of 1 or 2', () => {
    for (const language of [1, 2]) {
      expect(
        exportCreateSchema.safeParse({
          kind: ExportKind.REPORT,
          key: 'sales',
          format: ExportFormat.XLSX,
          query: { from: '2026-10-01', to: '2026-10-05' },
          language,
        }).success,
      ).toBe(true);
    }
  });

  it('refuses a language other than 1 or 2, and an unknown kind or format', () => {
    expect(issuesOf({ kind: 2, key: 'customers', format: 1, language: 3 })).toStrictEqual([
      { code: 'invalid_value', path: 'language' },
    ]);
    expect(issuesOf({ kind: 9, key: 'customers', format: 1 })).toStrictEqual([
      { code: 'invalid_value', path: 'kind' },
    ]);
    expect(issuesOf({ kind: 2, key: 'customers', format: 9 })).toStrictEqual([
      { code: 'invalid_value', path: 'format' },
    ]);
  });

  it('refuses the names in place of the codes (numbers on the wire, API-DATA-04)', () => {
    expect(issuesOf({ kind: 'list', key: 'customers', format: 'csv' })).toStrictEqual([
      { code: 'invalid_value', path: 'kind' },
      { code: 'invalid_value', path: 'format' },
    ]);
  });

  it('refuses a key longer than the 60 characters of exports.key', () => {
    expect(issuesOf({ kind: 2, key: 'k'.repeat(61), format: 1 })).toStrictEqual([
      { code: 'too_big', path: 'key' },
    ]);
  });

  it('needs a key for a list and a report', () => {
    expect(issuesOf({ kind: ExportKind.LIST, format: ExportFormat.CSV })).toStrictEqual([
      { code: 'invalid_type', path: 'key' },
    ]);
    expect(issuesOf({ kind: ExportKind.REPORT, format: ExportFormat.PDF })).toStrictEqual([
      { code: 'invalid_type', path: 'key' },
    ]);
  });

  it('accepts a poster with a branch and a size', () => {
    for (const kind of [ExportKind.BOOKING_QR_POSTER, ExportKind.ATTENDANCE_QR_POSTER]) {
      for (const size of [ExportSize.A5, ExportSize.A6]) {
        expect(
          exportCreateSchema.safeParse({ kind, format: ExportFormat.PDF, branch_id: B3, size })
            .success,
        ).toBe(true);
      }
    }
  });

  it('refuses a poster as CSV on the member format', () => {
    expect(issuesOf({ kind: 4, format: 1, branch_id: B3, size: 2 })).toStrictEqual([
      { code: 'custom', path: 'format' },
    ]);
  });

  it('refuses a poster without a size as invalid_type on size', () => {
    expect(issuesOf({ kind: 3, format: 3, branch_id: B3 })).toStrictEqual([
      { code: 'invalid_type', path: 'size' },
    ]);
  });

  it('refuses a poster without a branch, and a size other than 1 A5 and 2 A6', () => {
    expect(issuesOf({ kind: 3, format: 3, size: 1 })).toStrictEqual([
      { code: 'invalid_type', path: 'branch_id' },
    ]);
    expect(issuesOf({ kind: 3, format: 3, branch_id: B3, size: 9 })).toStrictEqual([
      { code: 'invalid_value', path: 'size' },
    ]);
    expect(issuesOf({ kind: 3, format: 3, branch_id: B3, size: 'A5' })).toStrictEqual([
      { code: 'invalid_value', path: 'size' },
    ]);
  });
});

describe('add-data-export · Export', () => {
  const queued = {
    id: B3,
    kind: ExportKind.LIST,
    key: 'customers',
    format: ExportFormat.PDF,
    status: 'queued',
    truncated: false,
    created_at: '2026-10-05T11:00:00+06:30',
  };

  it('reads a queued export with the nullable members left out', () => {
    expect(exportSchema.safeParse(queued).success).toBe(true);
  });

  it('refuses a member the wire does not have, such as a storage key', () => {
    expect(exportSchema.safeParse({ ...queued, storage_key: 'exports/x.pdf' }).success).toBe(false);
  });

  it('refuses the names of #202 in place of the codes', () => {
    expect(exportSchema.safeParse({ ...queued, kind: 'list' }).success).toBe(false);
    expect(exportSchema.safeParse({ ...queued, format: 'pdf' }).success).toBe(false);
  });

  it('refuses a status that is not one of the four', () => {
    expect(exportSchema.safeParse({ ...queued, status: 'cancelled' }).success).toBe(false);
  });
});
