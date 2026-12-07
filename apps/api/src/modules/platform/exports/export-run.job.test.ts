import { ErrorCode, ExportFormat, ExportKind, ScopeType } from '@point/shared';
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
import type { Jobs } from '../jobs/jobs.service.js';
import type {
  ExportRow as ExportEntry,
  ExportsRepository,
  Requester,
} from '../repositories/exports.repository.js';
import type { RegisteredGrantSource } from '../settings/ports.js';
import type { StorageService } from '../storage/storage.service.js';
import { ExportFailed, ExportRunJob } from './export-run.job.js';
import { ExportPolicy } from './export-policy.js';
import { type ExportSource, ExportSources } from './export-source.js';

// add-data-export tasks 3.1 / 3.2 / 3.3 - the handler of `export.run`: the file, the retry, the rights at run
// time (owner EX1 = B) and the failure path with an error code and no text (design D4 / D5 / D9). Fakes stand
// for the database, the bucket and the events; the real run is the integration test's.

const ID = '0197a000-0000-7000-8000-000000000001';
const USER = '7c8d9e0f-1a2b-4c3d-8e4f-5a6b7c8d9e0f';
const B1 = '11111111-1111-4111-8111-111111111111';
const NOW = new Date('2026-10-05T04:30:00Z');

class FixedClock extends Clock {
  override now(): Date {
    return NOW;
  }
}

const grant = (code: string, branches: string[] | null): AssignmentRow => ({
  code,
  module: code.split('.')[0] ?? code,
  scope_type: branches === null ? ScopeType.COMPANY : ScopeType.BRANCHES,
  revoked_at: null,
  permission_archived_at: null,
  role_archived_at: null,
  role_status: 1,
  branch_ids: branches ?? [],
});

const ENTRY: ExportEntry = {
  id: ID,
  requested_by_user_id: USER,
  kind: ExportKind.LIST,
  key: 'bookings',
  format: ExportFormat.CSV,
  query: {},
  branch_id: null,
  size: null,
  language: 2,
  row_count: 2,
  error_params: null,
  requested_at: NOW,
  business_date: '2026-10-05',
  created_at: NOW,
};

const ACTIVE: Requester = {
  user_status: 1,
  ui_language: 2,
  employee_id: 'e1',
  employee_status: 1,
  company_id: 'c1',
};

interface Options {
  total?: number;
  assignments?: AssignmentRow[];
  requester?: Requester | null;
  stored?: boolean;
  storeFails?: boolean;
  readFails?: Error;
}

function setup(options: Options = {}) {
  const state = { inTx: false };
  const log = {
    puts: [] as { key: string; inTx: boolean; body: Buffer }[],
    deletes: [] as string[],
    stored: [] as GeneratedFile[],
    events: [] as DomainEvent[],
    errorParams: [] as Record<string, number>[],
    scopes: [] as Scope[],
  };
  const total = options.total ?? 2;
  const source: ExportSource = {
    kind: ExportKind.LIST,
    key: 'bookings',
    module: 'booking',
    parseQuery: (raw) => raw,
    rangeOf: () => ({ from: '2026-10-05', to: '2026-10-05' }),
    count: () => Promise.resolve(total),
    pages: async function* (_tx, _query, scope) {
      log.scopes.push(scope);
      if (options.readFails !== undefined) throw options.readFails;
      yield Array.from({ length: Math.min(total, 500) }, (_, i) => ({ name: `row ${i}` }));
    },
    columns: () => [{ key: 'name', header: 'Name', type: 'text' }],
    summary: () => [],
  };
  const sources = new ExportSources();
  sources.register(source);
  const inside = async <T>(work: (tx: Tx) => Promise<T>): Promise<T> => {
    state.inTx = true;
    try {
      return await work({} as Tx);
    } finally {
      state.inTx = false;
    }
  };
  const runner = { run: inside, snapshot: inside } as unknown as TransactionRunner;
  const repository = {
    findById: () => Promise.resolve(ENTRY),
    requesterOf: () =>
      Promise.resolve(options.requester === undefined ? ACTIVE : options.requester),
    setErrorParams: (_tx: Tx, _id: string, params: Record<string, number>) => {
      log.errorParams.push(params);
      return Promise.resolve();
    },
  } as unknown as ExportsRepository;
  const attachments = {
    findGenerated: () => Promise.resolve(options.stored === true ? [{ id: 'a' }] : []),
    newGeneratedKey: (ext: string, prefix = 'att') => ({
      id: 'att-1',
      storage_key: `${prefix}/2026/10/att-1/original.${ext}`,
    }),
    storeGenerated: (_tx: Tx, file: GeneratedFile) => {
      if (options.storeFails === true)
        return Promise.reject(new Error('attachments insert failed'));
      log.stored.push(file);
      return Promise.resolve(file);
    },
  } as unknown as Attachments;
  const storage = {
    put: (key: string, body: Buffer) => {
      log.puts.push({ key, inTx: state.inTx, body });
      return Promise.resolve();
    },
    delete: (key: string) => {
      log.deletes.push(key);
      return Promise.resolve();
    },
  } as unknown as StorageService;
  const events = {
    collect: (event: DomainEvent) => log.events.push(event),
  } as unknown as DomainEvents;
  const grantSource = {
    rowsFor: () =>
      Promise.resolve({
        assignments: options.assignments ?? [
          grant('data.export', null),
          grant('booking.view', null),
        ],
        branches: [],
      } satisfies GrantSourceRows),
  } as unknown as RegisteredGrantSource;
  const job = new ExportRunJob(
    {} as Jobs,
    runner,
    repository,
    new ExportPolicy(sources),
    sources,
    grantSource,
    attachments,
    storage,
    events,
    new FixedClock(),
  );
  return { job, log };
}

const attempt = (retry_count: number) => ({ id: ID, retry_count, retry_limit: 3 });
const FILE = 'point-bookings-2026-10-05_2026-10-05.csv';

describe('export.run - the file (design D4)', () => {
  it('stores one object under exports/, one attachments row and tells the requester', async () => {
    const { job, log } = setup();
    await expect(job.handle({ export_id: ID }, attempt(0))).resolves.toStrictEqual({
      row_count: 2,
      truncated: false,
    });
    expect(log.puts).toHaveLength(1);
    expect(log.puts[0]?.key).toBe('exports/2026/10/att-1/original.csv');
    expect(log.puts[0]?.body.toString('utf8')).toBe('\uFEFFName\r\nrow 0\r\nrow 1\r\n');
    expect(log.stored).toHaveLength(1);
    expect(log.stored[0]).toMatchObject({
      entity_type: 'exports',
      entity_id: ID,
      kind: 1,
      file_name: FILE,
      uploaded_by_user_id: USER,
      company_id: 'c1',
    });
    expect(log.events).toStrictEqual([
      {
        name: 'export.ready',
        payload: { export_id: ID, status: 'completed', file_name: FILE },
        rooms: [`user:${USER}`],
      },
    ]);
  });

  it('puts the object outside any transaction (CG-DB-10)', async () => {
    const { job, log } = setup();
    await job.handle({ export_id: ID }, attempt(0));
    expect(log.puts.map((put) => put.inTx)).toStrictEqual([false]);
  });

  it('a retry after the file was stored makes no second object or row and announces once', async () => {
    const { job, log } = setup({ stored: true });
    await job.handle({ export_id: ID }, attempt(1));
    expect([log.puts.length, log.stored.length, log.events.length]).toStrictEqual([0, 0, 1]);
    expect(log.events[0]?.payload).toMatchObject({ status: 'completed', file_name: FILE });
  });

  it('deletes the object and fails the attempt when the attachments insert fails', async () => {
    const { job, log } = setup({ storeFails: true });
    await expect(job.handle({ export_id: ID }, attempt(0))).rejects.toThrow(
      'attachments insert failed',
    );
    expect(log.deletes).toStrictEqual([log.puts[0]?.key]);
    expect(log.events).toStrictEqual([]);
  });
});

describe('export.run - the rights at run time (owner EX1 = B)', () => {
  it.each([
    ['data.export taken away', { assignments: [grant('booking.view', null)] }],
    ['the source code taken away', { assignments: [grant('data.export', null)] }],
    ['a disabled user', { requester: { ...ACTIVE, user_status: 0 } }],
    ['an inactive employee', { requester: { ...ACTIVE, employee_status: 3 } }],
    ['a user that is gone', { requester: null }],
  ] satisfies [string, Options][])(
    '%s ends the export as failed `forbidden` at once, with no file',
    async (_name, options) => {
      const { job, log } = setup(options);
      const error = await job.handle({ export_id: ID }, attempt(0)).catch((e: unknown) => e);
      expect(error).toMatchObject({ code: ErrorCode.FORBIDDEN, final: true });
      expect(log.puts).toStrictEqual([]);
      expect(log.stored).toStrictEqual([]);
      expect(log.events).toStrictEqual([
        {
          name: 'export.ready',
          payload: { export_id: ID, status: 'failed', file_name: FILE, error_code: 'forbidden' },
          rooms: [`user:${USER}`],
        },
      ]);
    },
  );

  it('tells a lost right once, not again on the retries', async () => {
    const { job, log } = setup({ requester: null });
    await job.handle({ export_id: ID }, attempt(2)).catch(() => undefined);
    expect(log.events).toStrictEqual([]);
  });

  it('reads with the scope the requester holds now (branches shrunk to B1)', async () => {
    const { job, log } = setup({
      assignments: [grant('data.export', null), grant('booking.view', [B1])],
    });
    await job.handle({ export_id: ID }, attempt(0));
    expect(log.scopes).toHaveLength(1);
    expect(log.scopes[0]?.all).toBe(false);
    expect([...(log.scopes[0]?.branchIds ?? [])]).toStrictEqual([B1]);
  });
});

describe('export.run - the failure path (design D9)', () => {
  it('over 50,000 rows at run time fails with export_too_large and its numbers on the last attempt only', async () => {
    const early = setup({ total: 50_001 });
    await expect(early.job.handle({ export_id: ID }, attempt(1))).rejects.toMatchObject({
      code: 'export_too_large',
    });
    expect(early.log.events).toStrictEqual([]);

    const last = setup({ total: 50_001 });
    await expect(last.job.handle({ export_id: ID }, attempt(3))).rejects.toMatchObject({
      message: 'export_too_large',
    });
    expect(last.log.errorParams).toStrictEqual([{ row_count: 50_001, max_rows: 50_000 }]);
    expect(last.log.events).toHaveLength(1);
    expect(last.log.events[0]?.payload).toStrictEqual({
      export_id: ID,
      status: 'failed',
      file_name: FILE,
      error_code: 'export_too_large',
    });
    expect(last.log.puts).toStrictEqual([]);
  });

  it('any other error is internal_error on the last attempt, and no text reaches the event', async () => {
    const { job, log } = setup({ readFails: new Error('connection to 10.0.0.5 refused') });
    await expect(job.handle({ export_id: ID }, attempt(3))).rejects.toThrow('connection');
    expect(log.events).toHaveLength(1);
    expect(log.events[0]?.payload).toMatchObject({
      status: 'failed',
      error_code: 'internal_error',
    });
    expect(JSON.stringify(log.events)).not.toContain('10.0.0.5');
    expect(log.errorParams).toStrictEqual([]);
  });

  it('an earlier attempt of another error sends no event', async () => {
    const { job, log } = setup({ readFails: new Error('boom') });
    await expect(job.handle({ export_id: ID }, attempt(0))).rejects.toThrow('boom');
    expect(log.events).toStrictEqual([]);
  });

  it('ExportFailed has the code as its whole message', () => {
    const failed = new ExportFailed('range_too_long', { max_days: 366 });
    expect(failed.message).toBe('range_too_long');
    expect(failed.params).toStrictEqual({ max_days: 366 });
  });
});
