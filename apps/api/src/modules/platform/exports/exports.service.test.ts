import { ErrorCode, ExportFormat, ExportKind, ExportSize, ScopeType } from '@point/shared';
import { describe, expect, it } from 'vitest';

import { type AssignmentRow, GrantSet } from '../../../common/access/grant-set.js';
import { Clock } from '../../../common/clock/clock.js';
import type { TransactionRunner, Tx } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import type { Audit, AuditEvent } from '../audit/audit.service.js';

import type { Jobs } from '../jobs/jobs.service.js';
import type {
  ExportRow,
  ExportsRepository,
  NewExport,
} from '../repositories/exports.repository.js';
import type { SettingsReader } from '../settings/settings-reader.js';
import { ExportPolicy } from './export-policy.js';
import { type ExportSource, ExportSources } from './export-source.js';
import { ExportsService } from './exports.service.js';

// add-data-export tasks 2.3 / 2.4 - the size rules, the 200 and 202 paths and the audit row of
// `POST /v1/exports` (P8.EXP.01 · P8-RULE-08 · P8-RULE-20), with fakes for the database, the audit writer and
// the queue. The transaction itself (the rollback of the three writes together) is the integration test's.

const B3 = '3f9a2c1e-5b7d-4e8f-9a0b-1c2d3e4f5a6b';
const USER = '7c8d9e0f-1a2b-4c3d-8e4f-5a6b7c8d9e0f';
const NOW = new Date('2026-10-05T04:30:00Z'); // 11:00 AM in Yangon

class FixedClock extends Clock {
  override now(): Date {
    return NOW;
  }
}

const row = (code: string, scope: number, branchIds: string[] = []): AssignmentRow => ({
  code,
  module: code.split('.')[0] ?? code,
  scope_type: scope,
  revoked_at: null,
  permission_archived_at: null,
  role_archived_at: null,
  role_status: 1,
  branch_ids: branchIds,
});
const grantsOf = (...assignments: AssignmentRow[]) =>
  GrantSet.build({ assignments, branches: [] }, '2026-10-05');
const admin = grantsOf(
  row('data.export', ScopeType.COMPANY),
  row('booking.view', ScopeType.COMPANY),
  row('website.view', ScopeType.COMPANY),
);
const noExport = grantsOf(row('booking.view', ScopeType.COMPANY));

interface Calls {
  count: number;
  pages: number;
}

function sourceOf(total: number, calls: Calls): ExportSource<{ branch_id?: string }> {
  return {
    kind: ExportKind.LIST,
    key: 'bookings',
    module: 'booking',
    parseQuery: (raw) => raw as { branch_id?: string },
    rangeOf: () => ({ from: '2026-10-05', to: '2026-10-05' }),
    count: () => {
      calls.count += 1;
      return Promise.resolve(total);
    },
    pages: async function* () {
      calls.pages += 1;
      for (let from = 0; from < total; from += 500) {
        const size = Math.min(500, total - from);
        yield Array.from({ length: size }, (_, i) => ({ name: `row ${from + i}` }));
      }
    },
    columns: () => [{ key: 'name', header: 'Name', type: 'text' }],
    summary: () => [],
  };
}

function setup(total = 2, options: { auditFails?: boolean; ui_language?: number | null } = {}) {
  const calls: Calls = { count: 0, pages: 0 };
  const sources = new ExportSources();
  sources.register(sourceOf(total, calls));
  const audits: AuditEvent[] = [];
  const inserted: NewExport[] = [];
  const sent: { name: string; data: object; options: object }[] = [];
  const runner = {
    snapshot: <T>(work: (tx: Tx) => Promise<T>) => work({} as Tx),
    run: <T>(work: (tx: Tx) => Promise<T>) => work({} as Tx),
  } as unknown as TransactionRunner;
  const repository = {
    insert: (_tx: Tx, entry: NewExport, createdAt: Date): Promise<ExportRow> => {
      inserted.push(entry);
      return Promise.resolve({ ...entry, error_params: null, created_at: createdAt });
    },
    requesterOf: () =>
      Promise.resolve({
        user_status: 1,
        ui_language: options.ui_language === undefined ? 2 : options.ui_language,
        employee_id: 'e',
        employee_status: 1,
        company_id: 'c',
      }),
  } as unknown as ExportsRepository;
  const audit = {
    emit: (event: AuditEvent) => {
      if (options.auditFails === true) return Promise.reject(new Error('audit insert failed'));
      audits.push(event);
      return Promise.resolve();
    },
  } as unknown as Audit;
  const jobs = {
    send: (_tx: Tx, name: string, data: object, jobOptions: object) => {
      sent.push({ name, data, options: jobOptions });
      return Promise.resolve('job');
    },
  } as unknown as Jobs;
  const settings = {
    effective: () => Promise.resolve({ 'system.default_language': 1 }),
  } as unknown as SettingsReader;
  const service = new ExportsService(
    new ExportPolicy(sources),
    runner,
    repository,
    audit,
    jobs,
    settings,
    new FixedClock(),
  );
  return { service, calls, audits, inserted, sent };
}

const csv = { kind: ExportKind.LIST, key: 'bookings', format: ExportFormat.CSV } as const;
const caller = { user_id: USER, grants: admin };

describe('POST /v1/exports - the size rules (P8-RULE-08, spec "Rows are counted first")', () => {
  it.each([
    [0, 200],
    [5000, 200],
    [5001, 202],
    [50_000, 202],
  ])('a CSV of %i rows answers %i', async (total, status) => {
    const { service, inserted, audits } = setup(total);
    const outcome = await service.create(csv, caller);
    expect(outcome.status).toBe(status);
    expect(inserted).toHaveLength(status === 202 ? 1 : 0);
    expect(audits).toHaveLength(1);
  });

  it('50,001 rows is 422 export_too_large with the count and the cap; nothing is written', async () => {
    const { service, inserted, audits, sent } = setup(50_001);
    const error = await service.create(csv, caller).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ProblemException);
    expect(error).toMatchObject({
      code: ErrorCode.EXPORT_TOO_LARGE,
      status: 422,
      options: { context: { row_count: 50_001, max_rows: 50_000 } },
    });
    expect([inserted, audits, sent]).toStrictEqual([[], [], []]);
  });

  it('a PDF of 50,001 rows is 422 too, and a PDF of 2 rows is 202 with its full count', async () => {
    const pdf = { kind: ExportKind.LIST, key: 'bookings', format: ExportFormat.PDF } as const;
    const big = setup(50_001);
    await expect(big.service.create(pdf, caller)).rejects.toMatchObject({ status: 422 });
    const small = setup(2);
    const outcome = await small.service.create(pdf, caller);
    expect(outcome).toMatchObject({ status: 202, export: { status: 'queued', row_count: 2 } });
    // A PDF is never read on the request path: the job reads the rows.
    expect(small.calls.pages).toBe(0);
  });

  it('counts once and reads once, in pages of 500 (no query per row)', async () => {
    const { service, calls } = setup(1200);
    await service.create(csv, caller);
    expect(calls).toStrictEqual({ count: 1, pages: 1 });
  });

  it('the policy answers before anything is counted', async () => {
    const { service, calls, audits } = setup(2);
    await expect(service.create(csv, { user_id: USER, grants: noExport })).rejects.toMatchObject({
      status: 403,
      options: { context: { required: 'data.export' } },
    });
    expect(calls).toStrictEqual({ count: 0, pages: 0 });
    expect(audits).toStrictEqual([]);
  });
});

describe('POST /v1/exports - the 200 path', () => {
  it('answers the CSV with the file name of the pattern, the BOM and the header row plus the rows', async () => {
    const { service } = setup(2);
    const outcome = await service.create(csv, caller);
    if (outcome.status !== 200) throw new Error('expected 200');
    expect(outcome.file.file_name).toBe('point-bookings-2026-10-05_2026-10-05.csv');
    expect(outcome.file.media_type).toBe('text/csv; charset=utf-8');
    expect(outcome.file.body.toString('utf8')).toBe('\uFEFFName\r\nrow 0\r\nrow 1\r\n');
  });

  it('sends no file when the audit insert fails, and queues nothing', async () => {
    const { service, sent } = setup(2, { auditFails: true });
    await expect(service.create(csv, caller)).rejects.toThrow('audit insert failed');
    expect(sent).toStrictEqual([]);
  });
});

describe('POST /v1/exports - the 202 path', () => {
  it('stores the row, writes the audit row and sends the job whose data is the export id only', async () => {
    const { service, inserted, audits, sent } = setup(5001);
    const outcome = await service.create({ ...csv, query: { branch_id: B3 }, language: 1 }, caller);
    if (outcome.status !== 202) throw new Error('expected 202');
    const [stored] = inserted;
    expect(stored).toMatchObject({
      id: outcome.export.id,
      requested_by_user_id: USER,
      kind: ExportKind.LIST,
      key: 'bookings',
      format: ExportFormat.CSV,
      query: { branch_id: B3 },
      language: 1,
      row_count: 5001,
      business_date: '2026-10-05',
    });
    expect(sent).toStrictEqual([
      {
        name: 'export.run',
        data: { export_id: outcome.export.id },
        options: { id: outcome.export.id },
      },
    ]);
    expect(outcome.export).toMatchObject({
      kind: ExportKind.LIST,
      format: ExportFormat.CSV,
      status: 'queued',
      row_count: 5001,
      truncated: false,
      file_name: null,
      expires_at: null,
    });
    expect(audits[0]).toMatchObject({
      action: 'export.run',
      entity_id: outcome.export.id,
      branch_id: B3,
    });
  });

  it('keeps the business date of the request at 11:55 PM (the file name does not move)', async () => {
    const { service, inserted } = setup(5001);
    class Late extends Clock {
      override now(): Date {
        return new Date('2026-10-05T17:25:00Z'); // 11:55 PM in Yangon
      }
    }
    Object.assign(service, { clock: new Late() });
    await service.create(csv, caller);
    expect(inserted[0]?.business_date).toBe('2026-10-05');
  });

  it('does not send the job when the audit insert fails', async () => {
    const { service, sent } = setup(5001, { auditFails: true });
    await expect(service.create(csv, caller)).rejects.toThrow('audit insert failed');
    expect(sent).toStrictEqual([]);
  });
});

describe('POST /v1/exports - the audit row (P8-RULE-20)', () => {
  it('holds kind, key, format, query and the row count, and masks a phone to *** and 3 digits', async () => {
    const { service, audits } = setup(2);
    await service.create({ ...csv, query: { q: '09 7712 3456' } }, caller);
    expect(audits[0]).toMatchObject({
      action: 'export.run',
      entity_type: 'exports',
      branch_id: null,
      after: {
        kind: ExportKind.LIST,
        key: 'bookings',
        format: ExportFormat.CSV,
        query: { q: '***456' },
        row_count: 2,
      },
    });
    expect(JSON.stringify(audits)).not.toContain('7712');
  });

  it('stores and audits a list without a stray branch_id or size (branch_id set only for a poster)', async () => {
    const { service, audits, inserted } = setup(5001);
    await service.create({ ...csv, branch_id: B3, size: ExportSize.A5 }, caller);
    expect(inserted[0]).toMatchObject({ key: 'bookings', branch_id: null, size: null });
    expect(audits[0]?.branch_id).toBeNull();
  });

  it('stores and audits a poster without a stray key (key NULL for a poster)', async () => {
    const { service, audits, inserted } = setup(2);
    const poster = { kind: ExportKind.BOOKING_QR_POSTER, format: ExportFormat.PDF } as const;
    await service.create(
      { ...poster, key: 'customers', branch_id: B3, size: ExportSize.A6 },
      caller,
    );
    expect(inserted[0]).toMatchObject({ key: null, branch_id: B3, size: ExportSize.A6 });
    expect(audits[0]?.after).toMatchObject({ key: null });
  });

  it('takes the branch of a poster, and omits the row count', async () => {
    const { service, audits } = setup(2);
    const poster = {
      kind: ExportKind.BOOKING_QR_POSTER,
      format: ExportFormat.PDF,
      branch_id: B3,
      size: ExportSize.A5,
    } as const;
    const outcome = await service.create(poster, caller);
    expect(outcome).toMatchObject({ status: 202, export: { row_count: null } });
    expect(audits[0]?.branch_id).toBe(B3);
    expect(audits[0]?.after).not.toHaveProperty('row_count');
  });
});

describe('POST /v1/exports - the language (P8-RULE-08)', () => {
  it.each([
    [{ language: 1 as const }, 2, 1],
    [{}, 2, 2],
    [{}, null, 1],
  ])('body %j, ui_language %s gives %i', async (extra, ui, expected) => {
    const { service, inserted } = setup(5001, { ui_language: ui });
    await service.create({ ...csv, ...extra }, caller);
    expect(inserted[0]?.language).toBe(expected);
  });
});
