import { describe, expect, it } from 'vitest';

import { EXPORT_MAX_ROWS, EXPORT_PAGE_ROWS, EXPORT_SYNC_MAX_ROWS } from '../constants/export.js';
import { exportCreateSchema, exportSchema } from './export.js';

// add-data-export task 1.3 — spec "Only registered kinds, keys and formats are accepted" (P8.EXP.01 ·
// P8-RULE-08 · API-ERR-03): the shape of the body. Whether a key is registered is the service's 400.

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
});

describe('add-data-export · ExportCreate', () => {
  it('accepts a list with a key and each of the three formats', () => {
    for (const format of ['csv', 'xlsx', 'pdf']) {
      expect(exportCreateSchema.safeParse({ kind: 'list', key: 'customers', format }).success).toBe(
        true,
      );
    }
  });

  it('accepts a report with a query and a language of 1 or 2', () => {
    for (const language of [1, 2]) {
      expect(
        exportCreateSchema.safeParse({
          kind: 'report',
          key: 'sales',
          format: 'xlsx',
          query: { from: '2026-10-01', to: '2026-10-05' },
          language,
        }).success,
      ).toBe(true);
    }
  });

  it('refuses a language other than 1 or 2, and an unknown kind or format', () => {
    expect(issuesOf({ kind: 'list', key: 'customers', format: 'csv', language: 3 })).toStrictEqual([
      { code: 'invalid_value', path: 'language' },
    ]);
    expect(issuesOf({ kind: 'table', key: 'customers', format: 'csv' })).toStrictEqual([
      { code: 'invalid_value', path: 'kind' },
    ]);
    expect(issuesOf({ kind: 'list', key: 'customers', format: 'docx' })).toStrictEqual([
      { code: 'invalid_value', path: 'format' },
    ]);
  });

  it('needs a key for a list and a report', () => {
    expect(issuesOf({ kind: 'list', format: 'csv' })).toStrictEqual([
      { code: 'invalid_type', path: 'key' },
    ]);
    expect(issuesOf({ kind: 'report', format: 'pdf' })).toStrictEqual([
      { code: 'invalid_type', path: 'key' },
    ]);
  });

  it('accepts a poster with a branch and a size', () => {
    for (const kind of ['booking_qr_poster', 'attendance_qr_poster']) {
      for (const size of ['A5', 'A6']) {
        expect(
          exportCreateSchema.safeParse({ kind, format: 'pdf', branch_id: B3, size }).success,
        ).toBe(true);
      }
    }
  });

  it('refuses a poster as CSV on the member format', () => {
    expect(
      issuesOf({ kind: 'attendance_qr_poster', format: 'csv', branch_id: B3, size: 'A6' }),
    ).toStrictEqual([{ code: 'custom', path: 'format' }]);
  });

  it('refuses a poster without a size as invalid_type on size', () => {
    expect(issuesOf({ kind: 'booking_qr_poster', format: 'pdf', branch_id: B3 })).toStrictEqual([
      { code: 'invalid_type', path: 'size' },
    ]);
  });

  it('refuses a poster without a branch, and a size other than A5 and A6', () => {
    expect(issuesOf({ kind: 'booking_qr_poster', format: 'pdf', size: 'A5' })).toStrictEqual([
      { code: 'invalid_type', path: 'branch_id' },
    ]);
    expect(
      issuesOf({ kind: 'booking_qr_poster', format: 'pdf', branch_id: B3, size: 'A4' }),
    ).toStrictEqual([{ code: 'invalid_value', path: 'size' }]);
  });
});

describe('add-data-export · Export', () => {
  const queued = {
    id: B3,
    kind: 'list',
    key: 'customers',
    format: 'pdf',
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

  it('refuses a status that is not one of the four', () => {
    expect(exportSchema.safeParse({ ...queued, status: 'cancelled' }).success).toBe(false);
  });
});
