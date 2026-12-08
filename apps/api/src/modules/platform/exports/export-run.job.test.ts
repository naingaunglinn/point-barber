import {
  AttachmentKind,
  EmployeeStatus,
  ErrorCode,
  ExportFormat,
  ExportKind,
  ExportSize,
  GENERATED_FILE_NAME_PATTERN,
  ScopeType,
  UserStatus,
} from '@point/shared';
import { describe, expect, it } from 'vitest';

import {
  type AssignmentRow,
  type GrantSourceRows,
  type Scope,
} from '../../../common/access/grant-set.js';
import { Clock } from '../../../common/clock/clock.js';
import type { TransactionRunner, Tx } from '../../../common/database/transaction-runner.js';
import type { DomainEvent, DomainEvents } from '../../../common/events/domain-events.js';
import type { Attachments, GeneratedFile } from '../attachments/attachments.service.js';
import type { ExportRow, ExportsRepository } from '../repositories/exports.repository.js';
import type { RegisteredGrantSource } from '../settings/ports.js';
import { InMemoryStorageService } from '../storage/in-memory-storage.service.js';
import { ExportPolicy } from './export-policy.js';
import { ExportRunJob } from './export-run.job.js';
import { type ExportSource, ExportSources } from './export-source.js';

// add-data-export 3.1 - 3.3 - the handler of `export.run` (design D4 · D5 · D9), with fakes for the database,
// the bucket, the grants and the event collector.

const B1 = '1f9a2c1e-5b7d-4e8f-9a0b-1c2d3e4f5a61';
const B3 = '3f9a2c1e-5b7d-4e8f-9a0b-1c2d3e4f5a6b';
const USER = '7c8d9e0f-1a2b-4c3d-8e4f-5a6b7c8d9e0f';
const EXPORT_ID = '0199a3f2-7c1e-7b3a-9d4e-0000000000a1';
const NOW = new Date('2026-10-05T04:30:00Z'); // 11:00 AM in Yangon

class FixedClock extends Clock {
  override now(): Date {
    return NOW;
  }
}

const assignment = (code: string, scope: number, branchIds: string[] = []): AssignmentRow => ({
  code,
  module: code.split('.')[0] ?? code,
  scope_type: scope,
  revoked_at: null,
  permission_archived_at: null,
  role_archived_at: null,
  role_status: 1,
  branch_ids: branchIds,
});
const rowsOf = (...assignments: AssignmentRow[]): GrantSourceRows => ({
  assignments,
  branches: [],
});
const COMPANY = rowsOf(
  assignment('data.export', ScopeType.COMPANY),
  assignment('booking.view', ScopeType.COMPANY),
);

const stored = (over: Partial<ExportRow> = {}): ExportRow => ({
  id: EXPORT_ID,
  requested_by_user_id: USER,
  kind: ExportKind.LIST,
  key: 'bookings',
  format: ExportFormat.CSV,
  query: {},
  branch_id: null,
  size: null,
  language: 1,
  row_count: 5001,
  error_params: null,
  requested_at: NOW,
  business_date: '2026-10-05',
  created_at: NOW,
  ...over,
});

interface Setup {
  readonly rows?: GrantSourceRows;
  readonly total?: number;
  readonly row?: ExportRow | null;
  readonly userStatus?: number;
  readonly insertFails?: boolean;
  readonly existing?: boolean;
  readonly pagesFail?: boolean;
}

function setup(options: Setup = {}) {
  const log: string[] = [];
  const state = { inTx: false };
  const events: DomainEvent[] = [];
  const scopes: Scope[] = [];
  const inserted: GeneratedFile[] = [];
  const errorParams: Record<string, number>[] = [];
  const storage = new InMemoryStorageService();
  const realPut = storage.put.bind(storage);
  storage.put = (key, body, type) => {
    log.push(state.inTx ? 'put-in-tx' : 'put');
    return realPut(key, body, type);
  };
  const inTx = async <T>(work: (tx: Tx) => Promise<T>): Promise<T> => {
    state.inTx = true;
    try {
      return await work({} as Tx);
    } finally {
      state.inTx = false;
    }
  };
  const runner = { snapshot: inTx, run: inTx } as unknown as TransactionRunner;
  const repository = {
    findById: () => Promise.resolve(options.row === undefined ? stored() : options.row),
    requesterOf: () =>
      Promise.resolve({
        user_status: options.userStatus ?? UserStatus.ACTIVE,
        ui_language: 1,
        employee_id: 'e1',
        employee_status: EmployeeStatus.ACTIVE,
        company_id: 'c1',
      }),
    setErrorParams: (_tx: Tx, _id: string, params: Record<string, number>) => {
      errorParams.push(params);
      return Promise.resolve();
    },
  } as unknown as ExportsRepository;
  const source: ExportSource<object> = {
    kind: ExportKind.LIST,
    key: 'bookings',
    module: 'booking',
    parseQuery: (raw) => raw as object,
    rangeOf: () => ({ from: '2026-10-01', to: '2026-10-05' }),
    count: () => Promise.resolve(options.total ?? 5001),
    pages: async function* (_tx, _query, scope) {
      scopes.push(scope);
      if (options.pagesFail === true) throw new Error('boom: customer Ma Su 09 7712 3456');
      await Promise.resolve();
      yield [{ name: 'Ma Su' }];
    },
    columns: () => [{ key: 'name', header: 'Name', type: 'text' }],
    summary: () => [],
  };
  const sources = new ExportSources();
  sources.register(source);
  const attachments = {
    findGenerated: () =>
      Promise.resolve(
        options.existing === true
          ? [
              {
                kind: AttachmentKind.DOCUMENT,
                file_name: 'point-bookings-2026-10-01_2026-10-05.csv',
              },
            ]
          : [],
      ),
    newGeneratedKey: (ext: string, prefix = 'att') => ({
      id: 'att-1',
      storage_key: `${prefix}/2026/10/att-1/original.${ext}`,
    }),
    storeGenerated: (_tx: Tx, file: GeneratedFile) => {
      log.push('insert');
      if (options.insertFails === true) return Promise.reject(new Error('insert failed'));
      inserted.push(file);
      return Promise.resolve(file);
    },
  } as unknown as Attachments;
  const collector = {
    collect: (event: DomainEvent) => {
      log.push(`event:${event.name}`);
      events.push(event);
    },
  } as unknown as DomainEvents;
  const grantSource = {
    rowsFor: () => Promise.resolve(options.rows ?? COMPANY),
  } as unknown as RegisteredGrantSource;
  const job = new ExportRunJob(
    runner,
    repository,
    new ExportPolicy(sources),
    sources,
    grantSource,
    attachments,
    storage,
    collector,
    new FixedClock(),
  );
  return { job, log, events, scopes, inserted, errorParams, storage };
}

const FIRST = { retry_count: 0, retry_limit: 3 };
const LAST = { retry_count: 3, retry_limit: 3 };
const run = (job: ExportRunJob, attempt = FIRST) => job.handle({ export_id: EXPORT_ID }, attempt);

describe('export.run - the file (spec "The job export.run writes one file and tells the requester")', () => {
  it('Completed: one attachments row of kind 1 under exports/, one event to the requester only', async () => {
    const { job, inserted, events, storage } = setup();
    const output = await run(job);
    expect(output).toStrictEqual({ row_count: 5001, truncated: false });
    expect(inserted).toHaveLength(1);
    expect(inserted[0]).toMatchObject({
      entity_type: 'exports',
      entity_id: EXPORT_ID,
      kind: AttachmentKind.DOCUMENT,
      uploaded_by_user_id: USER,
      file_name: 'point-bookings-2026-10-01_2026-10-05.csv',
    });
    expect(inserted[0]?.storage_key.startsWith('exports/')).toBe(true);
    expect(storage.keys()).toStrictEqual([inserted[0]?.storage_key]);
    expect(events).toHaveLength(1);
    expect(events[0]?.rooms).toStrictEqual([`user:${USER}`]);
    expect(events[0]?.payload).toStrictEqual({
      export_id: EXPORT_ID,
      status: 'completed',
      file_name: 'point-bookings-2026-10-01_2026-10-05.csv',
    });
    expect(GENERATED_FILE_NAME_PATTERN.test(String(events[0]?.payload['file_name']))).toBe(true);
  });

  it('closes the transaction before the bucket is called and puts before it inserts', async () => {
    const { job, log } = setup();
    await run(job);
    expect(log).toStrictEqual(['put', 'insert', 'event:export.ready']);
  });

  it('a retry after the file was stored inserts no second row and sends the event once', async () => {
    const { job, inserted, events, log } = setup({ existing: true });
    const output = await run(job, { retry_count: 1, retry_limit: 3 });
    expect(inserted).toHaveLength(0);
    expect(log).toStrictEqual(['event:export.ready']);
    expect(events).toHaveLength(1);
    expect(events[0]?.payload['status']).toBe('completed');
    expect(output).toStrictEqual({ row_count: 5001, truncated: false });
  });

  it('the attachments insert fails after the put: the object is deleted and the attempt fails', async () => {
    const { job, storage, events } = setup({ insertFails: true });
    await expect(run(job)).rejects.toThrow('insert failed');
    expect(storage.keys()).toStrictEqual([]);
    expect(events).toHaveLength(0);
  });

  it('a purged row ends the job without a file', async () => {
    const { job, log } = setup({ row: null });
    expect(await run(job)).toBeUndefined();
    expect(log).toStrictEqual([]);
  });
});

describe('export.run - the rights at run time (spec "made with the rights the requester holds", EX1 = B)', () => {
  it('data.export taken away: failed with forbidden at once, nothing stored, no retry', async () => {
    const { job, log, events } = setup({ rows: rowsOf(assignment('booking.view', 1)) });
    expect(await run(job)).toStrictEqual({ error_code: ErrorCode.FORBIDDEN });
    expect(log).toStrictEqual(['event:export.ready']);
    expect(events[0]?.payload).toStrictEqual({
      export_id: EXPORT_ID,
      status: 'failed',
      file_name: 'point-bookings-2026-10-01_2026-10-05.csv',
      error_code: 'forbidden',
    });
  });

  it('the source code taken away: forbidden', async () => {
    const { job } = setup({ rows: rowsOf(assignment('data.export', 1)) });
    expect(await run(job)).toStrictEqual({ error_code: ErrorCode.FORBIDDEN });
  });

  it('a disabled user: forbidden, nothing stored', async () => {
    const { job, storage } = setup({ userStatus: UserStatus.DISABLED });
    expect(await run(job)).toStrictEqual({ error_code: ErrorCode.FORBIDDEN });
    expect(storage.keys()).toStrictEqual([]);
  });

  it('the branches shrank: the source reads with the scope held now (B1 only)', async () => {
    const { job, scopes } = setup({
      rows: rowsOf(
        assignment('data.export', ScopeType.COMPANY),
        assignment('booking.view', ScopeType.BRANCHES, [B1]),
      ),
    });
    await run(job);
    expect(scopes).toHaveLength(1);
    expect(scopes[0]?.all).toBe(false);
    expect([...(scopes[0]?.branchIds ?? [])]).toStrictEqual([B1]);
  });

  it('a poster whose branch left the grant: forbidden', async () => {
    const poster = stored({
      kind: ExportKind.BOOKING_QR_POSTER,
      key: null,
      format: ExportFormat.PDF,
      branch_id: B3,
      size: ExportSize.A5,
    });
    const { job } = setup({
      row: poster,
      rows: rowsOf(assignment('website.view', ScopeType.BRANCHES, [B1])),
    });
    expect(await run(job)).toStrictEqual({ error_code: ErrorCode.FORBIDDEN });
  });
});

describe('export.run - the failure path (spec "A failed export is told to the requester with an error code")', () => {
  it('50,001 rows at run time: nothing stored; the last attempt tells export_too_large with its numbers', async () => {
    const { job, storage, events, errorParams, log } = setup({ total: 50_001 });
    await expect(run(job, LAST)).rejects.toThrow(ErrorCode.EXPORT_TOO_LARGE);
    expect(storage.keys()).toStrictEqual([]);
    expect(errorParams).toStrictEqual([{ row_count: 50_001, max_rows: 50_000 }]);
    expect(log).toStrictEqual(['event:export.ready']);
    expect(events[0]?.payload).toMatchObject({ status: 'failed', error_code: 'export_too_large' });
  });

  it('an attempt that is not the last sends nothing', async () => {
    const { job, events, errorParams } = setup({ total: 50_001 });
    await expect(run(job)).rejects.toThrow(ErrorCode.EXPORT_TOO_LARGE);
    expect(events).toHaveLength(0);
    expect(errorParams).toStrictEqual([]);
  });

  it('50,000 rows is still made', async () => {
    const { job } = setup({ total: 50_000 });
    expect(await run(job)).toStrictEqual({ row_count: 50_000, truncated: false });
  });

  it('any other failure is internal_error and its message never reaches the event', async () => {
    const { job, events } = setup({ pagesFail: true });
    await expect(run(job, LAST)).rejects.toThrow('boom');
    expect(events).toHaveLength(1);
    expect(events[0]?.payload['error_code']).toBe('internal_error');
    expect(JSON.stringify(events[0]?.payload)).not.toContain('boom');
    expect(JSON.stringify(events[0]?.payload)).not.toContain('7712');
  });

  it('a PDF is not built by this part: the last attempt fails as internal_error', async () => {
    const { job, events } = setup({ row: stored({ format: ExportFormat.PDF }) });
    await expect(run(job, LAST)).rejects.toThrow('part C');
    expect(events[0]?.payload['error_code']).toBe('internal_error');
  });
});
