import {
  ErrorCode,
  ExportFormat,
  ExportKind,
  ExportSize,
  ScopeType,
  type ExportCreate,
} from '@point/shared';
import { describe, expect, it } from 'vitest';

import {
  type AssignmentRow,
  type BranchAssignmentRow,
  GrantSet,
} from '../../../common/access/grant-set.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { ExportPolicy } from './export-policy.js';
import { type ExportRow, type ExportSource, ExportSources } from './export-source.js';

// add-data-export task 2.1 — spec "The export policy takes the code from `kind` and `key`" (P8.EXP.01 ·
// P8-RULE-08 · P8-RULE-01 · API-PERM-02 · API-PERM-03) and "The code `data.export` ... " (never alone).
// Fixture people: U Kyaw Zin (Admin, company), Ma Hnin (Manager, B3), Ko Zaw (B1), Ko Aung (Barber).

const B1 = 'b1';
const B3 = 'b3';
const TODAY = '2026-10-05';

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
const at = (branch: string): BranchAssignmentRow => ({
  branch_id: branch,
  effective_from: '2026-09-01',
  effective_to: null,
});
const grantsOf = (assignments: AssignmentRow[], branch: string) =>
  GrantSet.build({ assignments, branches: [at(branch)] }, TODAY);

const company = (...codes: string[]) => codes.map((code) => row(code, ScopeType.COMPANY));
const branches = (ids: string[], ...codes: string[]) =>
  codes.map((code) => row(code, ScopeType.BRANCHES, ids));

const kyawZin = grantsOf(
  company(
    'data.export',
    'customer.view',
    'booking.view',
    'website.view',
    'website.update',
    'attendance_qr.view',
  ),
  B3,
);
const hnin = grantsOf(
  branches([B3], 'customer.view', 'booking.view', 'website.view', 'attendance_qr.view'),
  B3,
);
const exportOnly = grantsOf(company('data.export'), B3);
const aung = grantsOf([], B3);
// `data.export` for B1 with `booking.view` at company scope, and the reverse (spec: the scope is the source's).
const zawNarrowExport = grantsOf(
  [...branches([B1], 'data.export'), ...company('booking.view')],
  B1,
);
const zawNarrowScreen = grantsOf(
  [...company('data.export'), ...branches([B1], 'booking.view')],
  B1,
);

function source(overrides: Partial<ExportSource<null>> = {}): ExportSource<null> {
  return {
    kind: ExportKind.LIST,
    key: 'bookings',
    module: 'booking',
    parseQuery: () => null,
    rangeOf: () => null,
    count: () => Promise.resolve(0),
    // An empty source: the policy never reads a row.
    pages: () =>
      (async function* (): AsyncGenerator<ExportRow[]> {
        yield [];
      })(),
    columns: () => [],
    summary: () => [],
    ...overrides,
  };
}

function policy(...sources: ExportSource<null>[]): ExportPolicy {
  const registry = new ExportSources();
  for (const one of sources) registry.register(one);
  return new ExportPolicy(registry);
}

const listBody = (
  key: string,
  format: ExportCreate['format'] = ExportFormat.CSV,
): ExportCreate => ({
  kind: ExportKind.LIST,
  key,
  format,
});
const poster = (
  kind: typeof ExportKind.BOOKING_QR_POSTER | typeof ExportKind.ATTENDANCE_QR_POSTER,
  branch: string,
): ExportCreate => ({ kind, format: ExportFormat.PDF, branch_id: branch, size: ExportSize.A5 });

function refusal(run: () => unknown): ProblemException {
  try {
    run();
  } catch (error) {
    if (error instanceof ProblemException) return error;
    throw error;
  }
  throw new Error('expected a refusal');
}

describe('ExportPolicy (task 2.1) — lists and reports', () => {
  const both = policy(
    source(),
    source({ key: 'customers', module: 'customer' }),
    source({ kind: ExportKind.REPORT, key: 'pnl', module: 'pnl', code: 'pnl.view' }),
  );

  it('Scenario: Manager without data.export → 403, context.required data.export', () => {
    const error = refusal(() => both.check(listBody('customers'), hnin));
    expect([error.code, error.status, error.options.context]).toStrictEqual([
      ErrorCode.FORBIDDEN,
      403,
      { required: 'data.export' },
    ]);
  });

  it('Scenario: data.export without the source read right → context.required booking.view', () => {
    const error = refusal(() => both.check(listBody('bookings'), exportOnly));
    expect([error.code, error.status, error.options.context]).toStrictEqual([
      ErrorCode.FORBIDDEN,
      403,
      { required: 'booking.view' },
    ]);
  });

  it('a report is refused with its own code, not `<module>.view`', () => {
    const error = refusal(() =>
      both.check({ kind: ExportKind.REPORT, key: 'pnl', format: ExportFormat.PDF }, kyawZin),
    );
    expect(error.options.context).toStrictEqual({ required: 'pnl.view' });
  });

  it('Scenario: Barber → 403 data.export for list and report', () => {
    for (const kind of [ExportKind.LIST, ExportKind.REPORT]) {
      const error = refusal(() =>
        both.check({ kind, key: 'customers', format: ExportFormat.CSV }, aung),
      );
      expect([error.status, error.options.context]).toStrictEqual([
        403,
        { required: 'data.export' },
      ]);
    }
  });

  it('Scenario: An unknown key without data.export is 403, not 400; with it 400 on `key`', () => {
    const refused = refusal(() => both.check(listBody('nothing_like_it'), hnin));
    expect([refused.status, refused.options.context]).toStrictEqual([
      403,
      { required: 'data.export' },
    ]);
    const unknown = refusal(() => both.check(listBody('nothing_like_it'), kyawZin));
    expect([unknown.code, unknown.status, unknown.options.errors?.[0]?.field]).toStrictEqual([
      ErrorCode.VALIDATION,
      400,
      'key',
    ]);
  });

  it('a key of the other kind is not a registered key (a report key asked as a list)', () => {
    const error = refusal(() => both.check(listBody('pnl'), kyawZin));
    expect([error.status, error.options.errors?.[0]?.field]).toStrictEqual([400, 'key']);
  });

  it('a format the key does not allow is 400 on `format`, after data.export and before the screen right', () => {
    const csvOnly = policy(source({ formats: [ExportFormat.CSV] }));
    const error = refusal(() => csvOnly.check(listBody('bookings', ExportFormat.PDF), kyawZin));
    expect([error.status, error.options.errors?.[0]?.field]).toStrictEqual([400, 'format']);
    // A caller without the screen right learns about the format first: the 400 precedes the source's 403.
    const onlyExport = refusal(() =>
      csvOnly.check(listBody('bookings', ExportFormat.PDF), exportOnly),
    );
    expect(onlyExport.status).toBe(400);
  });

  it('Scenario: Admin passes and reads at company scope', () => {
    const access = both.check(listBody('customers'), kyawZin);
    expect(access).toMatchObject({ kind: 'source', scope: { all: true } });
  });

  it("Scenario: Ma Hnin with data.export would read only her branch (the scope is the screen's)", () => {
    const withExport = grantsOf(
      [...company('data.export'), ...branches([B3], 'customer.view')],
      B3,
    );
    const access = both.check(listBody('customers'), withExport);
    expect(access).toMatchObject({ kind: 'source', scope: { all: false } });
    if (access.kind !== 'source') throw new Error('expected a source');
    expect([...access.scope.branchIds]).toStrictEqual([B3]);
  });

  it('data.export at one branch, the screen at company scope → the screen is company wide', () => {
    const access = both.check(listBody('bookings'), zawNarrowExport);
    expect(access).toMatchObject({ kind: 'source', scope: { all: true } });
  });

  it('data.export at company scope, the screen at one branch → the screen is that branch', () => {
    const access = both.check(listBody('bookings'), zawNarrowScreen);
    if (access.kind !== 'source') throw new Error('expected a source');
    expect([access.scope.all, [...access.scope.branchIds]]).toStrictEqual([false, [B1]]);
  });
});

describe('ExportPolicy (task 2.1) — posters', () => {
  const posters = policy();

  it('Scenario: A poster needs no data.export — Ma Hnin for B3', () => {
    expect(posters.check(poster(ExportKind.BOOKING_QR_POSTER, B3), hnin)).toStrictEqual({
      kind: 'poster',
      module: 'website',
      branch_id: B3,
    });
    expect(posters.check(poster(ExportKind.ATTENDANCE_QR_POSTER, B3), hnin)).toMatchObject({
      module: 'attendance_qr',
    });
  });

  it("Scenario: B1 is outside Ma Hnin's grant → 403 out_of_scope", () => {
    const error = refusal(() => posters.check(poster(ExportKind.BOOKING_QR_POSTER, B1), hnin));
    expect([error.code, error.status]).toStrictEqual([ErrorCode.OUT_OF_SCOPE, 403]);
  });

  it('Scenario: Barber → 403, required website.view / attendance_qr.view', () => {
    const booking = refusal(() => posters.check(poster(ExportKind.BOOKING_QR_POSTER, B3), aung));
    const attendance = refusal(() =>
      posters.check(poster(ExportKind.ATTENDANCE_QR_POSTER, B3), aung),
    );
    expect([booking.options.context, attendance.options.context]).toStrictEqual([
      { required: 'website.view' },
      { required: 'attendance_qr.view' },
    ]);
  });

  it('holding data.export is not enough for a poster', () => {
    const error = refusal(() =>
      posters.check(poster(ExportKind.BOOKING_QR_POSTER, B3), exportOnly),
    );
    expect(error.options.context).toStrictEqual({ required: 'website.view' });
  });

  it('a poster is allowed for a holder of any website code, not only website.view', () => {
    const updater = grantsOf(branches([B3], 'website.update'), B3);
    expect(posters.check(poster(ExportKind.BOOKING_QR_POSTER, B3), updater)).toMatchObject({
      kind: 'poster',
    });
  });
});

describe('ExportSources (task 2.2)', () => {
  it('finds a source by kind and key, and nothing for an unknown pair', () => {
    const registry = new ExportSources();
    const customers = source({ key: 'customers', module: 'customer' });
    registry.register(customers);
    expect(registry.find(ExportKind.LIST, 'customers')).toBe(customers);
    expect(registry.find(ExportKind.REPORT, 'customers')).toBeUndefined();
    expect(registry.find(ExportKind.LIST, 'bookings')).toBeUndefined();
  });

  it('stops a duplicate registration and names it', () => {
    const registry = new ExportSources();
    registry.register(source());
    expect(() => registry.register(source())).toThrow('kind 2 bookings is registered twice');
  });

  it('accepts no registration after freeze()', () => {
    const registry = new ExportSources();
    registry.freeze();
    expect(() => registry.register(source())).toThrow(
      'kind 2 bookings is registered after start-up',
    );
  });
});
