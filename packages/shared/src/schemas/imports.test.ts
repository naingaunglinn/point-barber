import { describe, expect, it } from 'vitest';

import {
  importCreateSchema,
  importJobSchema,
  importMappingSchema,
  importOptionsSchema,
  importRowSchema,
} from './imports.js';

// add-data-import task 1.4 - the DTOs of P8.IMP.03 / 05 / 07.
const ID = '7c8d9e0f-1a2b-4c3d-8e4f-5a6b7c8d9e0f';
const USER = { user_id: '3f9a2c1e-5b7d-4e8f-9a0b-1c2d3e4f5a6b', display_name: 'U Kyaw Zin' };
const FILE = {
  id: ID,
  entity_type: 'import_jobs',
  entity_id: '3f9a2c1e-5b7d-4e8f-9a0b-1c2d3e4f5a6b',
  kind: 3,
  file_name: 'customers.csv',
  mime_type: 'text/csv',
  size_bytes: 120,
  image: null,
  staging: false,
  expires_at: null,
  uploaded_by: USER,
  uploaded_at: '2026-10-05T10:00:00+06:30',
  deleted_at: null,
};
const JOB = {
  id: ID,
  source: 2,
  entity_type: 'customers',
  status: 1,
  processing: null,
  file: FILE,
  headers: ['name', 'phone'],
  total_rows: 0,
  valid_rows: 0,
  error_rows: 0,
  imported_rows: 0,
  skipped_rows: 0,
  created_by: USER,
  created_at: '2026-10-05T10:00:00+06:30',
  updated_at: '2026-10-05T10:00:00+06:30',
};

const issuesOf = (result: ReturnType<typeof importCreateSchema.safeParse>) =>
  result.success ? [] : result.error.issues.map((i) => ({ code: i.code, path: i.path.join('.') }));

describe('add-data-import - ImportCreate', () => {
  const ok = { source: 2, entity_type: 'customers', file_attachment_id: ID };

  it('accepts a body with and without options', () => {
    expect(importCreateSchema.safeParse(ok).success).toBe(true);
    expect(importCreateSchema.safeParse({ ...ok, options: { sheet_name: 'Sheet1' } }).success).toBe(
      true,
    );
  });

  it('names source 3, entity sales and a missing file in the issues', () => {
    expect(issuesOf(importCreateSchema.safeParse({ ...ok, source: 3 }))).toStrictEqual([
      { code: 'invalid_value', path: 'source' },
    ]);
    expect(issuesOf(importCreateSchema.safeParse({ ...ok, entity_type: 'sales' }))).toStrictEqual([
      { code: 'invalid_value', path: 'entity_type' },
    ]);
    const { file_attachment_id: _omitted, ...missing } = ok;
    expect(issuesOf(importCreateSchema.safeParse(missing))).toStrictEqual([
      { code: 'invalid_type', path: 'file_attachment_id' },
    ]);
  });

  it('refuses an unknown member', () => {
    expect(importCreateSchema.safeParse({ ...ok, extra: 1 }).success).toBe(false);
  });
});

describe('add-data-import - ImportOptions', () => {
  it('reads effective_from as a date or null, sheet_name as null, and defaults the categories to true', () => {
    expect(importOptionsSchema.parse({})).toStrictEqual({ create_missing_categories: true });
    expect(
      importOptionsSchema.parse({ effective_from: '2026-10-05', sheet_name: null }),
    ).toStrictEqual({
      effective_from: '2026-10-05',
      sheet_name: null,
      create_missing_categories: true,
    });
    expect(importOptionsSchema.parse({ effective_from: null }).effective_from).toBeNull();
    expect(importOptionsSchema.safeParse({ effective_from: '05/10/2026' }).success).toBe(false);
    expect(importOptionsSchema.parse({ create_missing_categories: false })).toStrictEqual({
      create_missing_categories: false,
    });
  });
});

describe('add-data-import - ImportMapping', () => {
  it('accepts an empty mapping (the service answers 422 import_mapping_incomplete)', () => {
    expect(importMappingSchema.safeParse({ mapping: {} }).success).toBe(true);
  });

  it('needs the mapping member and string headers', () => {
    expect(importMappingSchema.safeParse({}).success).toBe(false);
    expect(importMappingSchema.safeParse({ mapping: { name: 3 } }).success).toBe(false);
  });
});

describe('add-data-import - ImportJob and ImportRow responses', () => {
  it('ImportJob is strict', () => {
    expect(importJobSchema.safeParse(JOB).success).toBe(true);
    expect(importJobSchema.safeParse({ ...JOB, storage_key: 'x' }).success).toBe(false);
    expect(importJobSchema.safeParse({ ...JOB, processing: 'validating' }).success).toBe(true);
    expect(importJobSchema.safeParse({ ...JOB, status: 5 }).success).toBe(false);
  });

  it('ImportRow is strict and its outcome is one of three kinds', () => {
    const row = { row_number: 1, status: 2, raw_data: { name: 'Ko Phyo' }, errors: [] };
    expect(importRowSchema.safeParse(row).success).toBe(true);
    expect(
      importRowSchema.safeParse({ ...row, outcome: { kind: 'reuse_existing', entity_id: ID } })
        .success,
    ).toBe(true);
    expect(importRowSchema.safeParse({ ...row, outcome: { kind: 'merge' } }).success).toBe(false);
    expect(importRowSchema.safeParse({ ...row, extra: 1 }).success).toBe(false);
    expect(importRowSchema.safeParse({ ...row, status: 6 }).success).toBe(false);
  });
});
