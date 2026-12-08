import { ErrorCode, ExportFormat, ExportKind, ExportSize, ScopeType } from '@point/shared';
import { describe, expect, it } from 'vitest';

import { type AssignmentRow, GrantSet } from '../../../common/access/grant-set.js';
import { Clock } from '../../../common/clock/clock.js';
import type { TransactionRunner, Tx } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import type {
  ExportJobItem,
  ExportJobsRepository,
} from '../repositories/export-jobs.repository.js';
import type { ExportRow } from '../repositories/exports.repository.js';
import type { StorageService } from '../storage/storage.service.js';
import { ExportJobs } from './export-jobs.js';
import { ExportPolicy } from './export-policy.js';
import { type ExportSource, ExportSources } from './export-source.js';
import { toExportDto } from './export-view.js';

// add-data-export 3.4 / 3.5 - *My exports* and the link (design D6 · R3 = B) over a fake repository; the SQL is
// the integration test's.

const mmt = (local: string) => new Date(`${local}+06:30`);
const USER = '7c8d9e0f-1a2b-4c3d-8e4f-5a6b7c8d9e0f';
const OTHER = '8c8d9e0f-1a2b-4c3d-8e4f-5a6b7c8d9e0f';
const ID = '0199a3f2-7c1e-7b3a-9d4e-0000000000a1';
const B3 = '3f9a2c1e-5b7d-4e8f-9a0b-1c2d3e4f5a6b';

class MovingClock extends Clock {
  constructor(public at: Date) {
    super();
  }
  override now(): Date {
    return this.at;
  }
}

const assignment = (code: string): AssignmentRow => ({
  code,
  module: code.split('.')[0] ?? code,
  scope_type: ScopeType.COMPANY,
  revoked_at: null,
  permission_archived_at: null,
  role_archived_at: null,
  role_status: 1,
  branch_ids: [],
});
const grantsOf = (...codes: string[]) =>
  GrantSet.build({ assignments: codes.map(assignment), branches: [] }, '2026-10-05');
const admin = grantsOf('data.export', 'booking.view');

const exportRow = (over: Partial<ExportRow> = {}): ExportRow => ({
  id: ID,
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
  requested_at: mmt('2026-10-05T11:00:00'),
  business_date: '2026-10-05',
  created_at: mmt('2026-10-05T11:00:00'),
  ...over,
});

const file = (uploaded: string) => ({
  file_name: 'point-bookings-2026-10-05_2026-10-05.csv',
  size_bytes: 120_000,
  uploaded_at: mmt(uploaded),
  storage_key: 'exports/2026/10/a/original.csv',
});

const item = (over: Partial<ExportJobItem> = {}): ExportJobItem => ({
  row: exportRow(),
  job_state: 'completed',
  job_output: { row_count: 5001, truncated: false },
  file: file('2026-10-05T11:00:00'),
  ...over,
});

function setup(found: ExportJobItem | null, at = '2026-10-05T11:05:00') {
  const clock = new MovingClock(mmt(at));
  const signed: { key: string; name: string | undefined; seconds: number }[] = [];
  const sources = new ExportSources();
  const bookings: ExportSource<object> = {
    kind: ExportKind.LIST,
    key: 'bookings',
    module: 'booking',
    parseQuery: (raw) => raw as object,
    rangeOf: () => null,
    count: () => Promise.resolve(0),
    pages: async function* () {
      await Promise.resolve();
      yield [];
    },
    columns: () => [],
    summary: () => [],
  };
  sources.register(bookings);
  const runner = {
    snapshot: <T>(work: (tx: Tx) => Promise<T>) => work({} as Tx),
  } as unknown as TransactionRunner;
  const repository = {
    byId: (_tx: Tx, id: string, userId: string) =>
      Promise.resolve(
        found !== null && found.row.id === id && found.row.requested_by_user_id === userId
          ? found
          : null,
      ),
    recent: (_tx: Tx, userId: string) =>
      Promise.resolve(found !== null && found.row.requested_by_user_id === userId ? [found] : []),
  } as unknown as ExportJobsRepository;
  const storage = {
    presignGet: (key: string, options: { downloadName?: string; expiresInSeconds: number }) => {
      signed.push({ key, name: options.downloadName, seconds: options.expiresInSeconds });
      return Promise.resolve(`https://bucket.test/${key}?sig=1`);
    },
  } as unknown as StorageService;
  const service = new ExportJobs(runner, repository, new ExportPolicy(sources), storage, clock);
  return { service, clock, signed };
}

const refused = async (work: Promise<unknown>) =>
  work.then(
    () => undefined,
    (error: unknown) => error as ProblemException,
  );

describe('the export read model (spec "My exports lists the caller\'s own live exports")', () => {
  it('Completed detail: size, completed_at and expires_at = uploaded_at + 24 h', async () => {
    const { service } = setup(item());
    expect(await service.get(ID, USER)).toStrictEqual({
      id: ID,
      kind: ExportKind.LIST,
      key: 'bookings',
      format: ExportFormat.CSV,
      status: 'completed',
      row_count: 5001,
      truncated: false,
      file_name: 'point-bookings-2026-10-05_2026-10-05.csv',
      size_bytes: 120_000,
      error_code: null,
      error_params: null,
      created_at: '2026-10-05T11:00:00+06:30',
      completed_at: '2026-10-05T11:00:00+06:30',
      expires_at: '2026-10-06T11:00:00+06:30',
    });
  });

  it.each([
    ['created', 'queued'],
    ['retry', 'queued'],
    ['active', 'running'],
  ] as const)('job state %s is %s with no file and no code', (state, status) => {
    const dto = toExportDto(item({ job_state: state, job_output: null, file: null }));
    expect(dto).toMatchObject({ status, file_name: null, completed_at: null, error_code: null });
  });

  it('a state the mapping does not name (cancelled), or no job, is failed / internal_error', () => {
    for (const job_state of ['cancelled', null]) {
      const dto = toExportDto(item({ job_state, job_output: null, file: null }));
      expect(dto).toMatchObject({ status: 'failed', error_code: ErrorCode.INTERNAL_ERROR });
    }
  });

  it('a failed job shows its code and the numbers; free text becomes internal_error', () => {
    const failed = {
      job_state: 'failed',
      file: null,
      row: exportRow({ error_params: { row_count: 50_001, max_rows: 50_000 } }),
    };
    const known = toExportDto(item({ ...failed, job_output: { message: 'export_too_large' } }));
    expect(known).toMatchObject({
      status: 'failed',
      error_code: 'export_too_large',
      error_params: { row_count: 50_001, max_rows: 50_000 },
    });
    const text = toExportDto(item({ ...failed, job_output: { message: 'timeout of Ma Su 0977' } }));
    expect(text.error_code).toBe('internal_error');
    expect(JSON.stringify(text)).not.toContain('Ma Su');
  });

  it('a job that ended at once with an error code (a lost right) is failed with that code', () => {
    const dto = toExportDto(item({ file: null, job_output: { error_code: 'forbidden' } }));
    expect(dto).toMatchObject({ status: 'failed', error_code: 'forbidden', completed_at: null });
  });

  it('the queue-wait case: expires_at is the file time + 24 h, not the creation time', async () => {
    const waited = item({
      row: exportRow({ created_at: mmt('2026-10-05T22:30:00') }),
      file: file('2026-10-05T23:00:00'),
    });
    const { service, clock } = setup(waited, '2026-10-06T22:45:00');
    expect((await service.get(ID, USER)).expires_at).toBe('2026-10-06T23:00:00+06:30');
    clock.at = mmt('2026-10-06T23:00:00');
    expect((await service.get(ID, USER)).id).toBe(ID); // exactly 24 h is live
    clock.at = mmt('2026-10-06T23:00:01');
    expect((await refused(service.get(ID, USER)))?.code).toBe(ErrorCode.NOT_FOUND);
  });

  it('the failed case: live until created_at + 24 h, 404 after it', async () => {
    const failed = item({
      row: exportRow({ created_at: mmt('2026-10-05T08:00:00') }),
      job_state: 'failed',
      job_output: { message: 'internal_error' },
      file: null,
    });
    const { service, clock } = setup(failed, '2026-10-06T08:00:00');
    expect((await service.get(ID, USER)).status).toBe('failed');
    clock.at = mmt('2026-10-06T08:00:01');
    expect((await refused(service.get(ID, USER)))?.code).toBe(ErrorCode.NOT_FOUND);
  });

  it("someone else's export, an unknown id and a malformed id are the same 404", async () => {
    const { service } = setup(item());
    for (const id of [ID, '0199a3f2-7c1e-7b3a-9d4e-0000000000ff', 'not-an-id']) {
      const user = id === ID ? OTHER : USER;
      const error = await refused(service.get(id, user));
      expect([error?.code, error?.status]).toStrictEqual([ErrorCode.NOT_FOUND, 404]);
    }
  });

  it('the list shows only the own exports', async () => {
    const { service } = setup(item());
    expect(await service.list(USER)).toHaveLength(1);
    expect(await service.list(OTHER)).toHaveLength(0);
  });
});

describe('GET /v1/exports/{id}/url (spec "A download link is a signed URL of 5 minutes")', () => {
  it('Within five minutes: 200 with expires_at now + 300 s and the download name', async () => {
    const { service, signed } = setup(item());
    const link = await service.url(ID, { user_id: USER, grants: admin });
    expect(link.expires_at).toBe('2026-10-05T11:10:00+06:30');
    expect(signed).toStrictEqual([
      {
        key: 'exports/2026/10/a/original.csv',
        name: 'point-bookings-2026-10-05_2026-10-05.csv',
        seconds: 300,
      },
    ]);
  });

  it('Still running or queued: 409 invalid_transition, nothing signed', async () => {
    for (const job_state of ['active', 'created']) {
      const { service, signed } = setup(item({ job_state, file: null, job_output: null }));
      const error = await refused(service.url(ID, { user_id: USER, grants: admin }));
      expect([error?.code, error?.status]).toStrictEqual([ErrorCode.INVALID_TRANSITION, 409]);
      expect(signed).toHaveLength(0);
    }
  });

  it('the boundary of 24 hours: 10:59:59 and 11:00:00 are 200, 11:00:01 and 11:30 are 409', async () => {
    const { service, clock } = setup(item());
    const caller = { user_id: USER, grants: admin };
    for (const at of ['2026-10-06T10:59:59', '2026-10-06T11:00:00']) {
      clock.at = mmt(at);
      expect((await service.url(ID, caller)).url).toContain('exports/');
    }
    for (const at of ['2026-10-06T11:00:01', '2026-10-06T11:30:00']) {
      clock.at = mmt(at);
      expect((await refused(service.url(ID, caller)))?.code).toBe(ErrorCode.INVALID_TRANSITION);
    }
  });

  it("a row that was purged, and another user's export, are 404; a file removed by hand is 409", async () => {
    const gone = setup(null);
    expect((await refused(gone.service.url(ID, { user_id: USER, grants: admin })))?.status).toBe(
      404,
    );
    const other = setup(item());
    expect((await refused(other.service.url(ID, { user_id: OTHER, grants: admin })))?.status).toBe(
      404,
    );
    const removed = setup(item({ file: null }));
    expect((await refused(removed.service.url(ID, { user_id: USER, grants: admin })))?.status).toBe(
      409,
    );
  });

  it('the right taken away after completion: 403 with context.required, nothing signed', async () => {
    const { service, signed } = setup(item());
    const error = await refused(
      service.url(ID, { user_id: USER, grants: grantsOf('booking.view') }),
    );
    expect([error?.code, error?.status]).toStrictEqual([ErrorCode.FORBIDDEN, 403]);
    expect(error?.options.context).toStrictEqual({ required: 'data.export' });
    const noSource = await refused(
      setup(item()).service.url(ID, { user_id: USER, grants: grantsOf('data.export') }),
    );
    expect(noSource?.options.context).toStrictEqual({ required: 'booking.view' });
    expect(signed).toHaveLength(0);
  });

  it('a 403 comes before a 409: a caller without the right learns nothing of the state', async () => {
    const { service } = setup(item({ job_state: 'active', file: null }));
    const error = await refused(service.url(ID, { user_id: USER, grants: grantsOf() }));
    expect(error?.status).toBe(403);
  });

  it('the poster of a manager: 200 with the view code alone, 403 after it is taken away', async () => {
    const poster = item({
      row: exportRow({
        kind: ExportKind.BOOKING_QR_POSTER,
        key: null,
        format: ExportFormat.PDF,
        branch_id: B3,
        size: ExportSize.A5,
      }),
    });
    const { service } = setup(poster);
    const link = await service.url(ID, { user_id: USER, grants: grantsOf('website.view') });
    expect(link.url).toContain('exports/');
    const error = await refused(
      service.url(ID, { user_id: USER, grants: grantsOf('booking.view') }),
    );
    expect([error?.status, error?.options.context]).toStrictEqual([
      403,
      { required: 'website.view' },
    ]);
  });
});
