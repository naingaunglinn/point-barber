import { randomUUID } from 'node:crypto';

import { ExportFormat, ExportKind, ExportSize } from '@point/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/common/database/prisma.service.js';
import { TransactionRunner } from '../src/common/database/transaction-runner.js';
import {
  ExportsRepository,
  type NewExport,
} from '../src/modules/platform/repositories/exports.repository.js';
import { type FreshDatabase, freshDatabase } from './helpers/databases.js';
import { createBranch, createPerson, testCompany } from './helpers/people.js';
import { type TestApp, startTestApp } from './helpers/test-app.js';

// add-data-export task 1.6 - the table `exports` and `ExportsRepository` (design D5 / D6 · owner EX9 = B): insert,
// find by id and requester, the requester's user and employee, delete past the clock; the role `point_app` reads
// and writes it; the CHECK constraints of DB Part 8 v1.3 refuse a kind, a format, a language and a size the spec
// does not list, and a business date that is not the Myanmar date of the request.
let db: FreshDatabase;
let t: TestApp;
let prisma: PrismaService;
let runner: TransactionRunner;
let repository: ExportsRepository;
let userId: string;
let otherUserId: string;
let branchId: string;

beforeAll(async () => {
  db = await freshDatabase();
  t = await startTestApp({ databaseUrl: db.url });
  prisma = t.app.get(PrismaService);
  runner = t.app.get(TransactionRunner);
  repository = t.app.get(ExportsRepository);
  const companyId = await testCompany(prisma);
  userId = (await createPerson(prisma, companyId)).userId;
  otherUserId = (await createPerson(prisma, companyId)).userId;
  branchId = await createBranch(prisma, companyId);
});
afterAll(async () => {
  await t.close();
  await db.drop();
});

const entry = (requester: string): NewExport => ({
  id: randomUUID(),
  requested_by_user_id: requester,
  kind: ExportKind.LIST,
  key: 'customers',
  format: ExportFormat.CSV,
  query: { q: 'Ma Hnin' },
  branch_id: null,
  size: null,
  language: 2,
  row_count: 5001,
  requested_at: new Date('2026-10-05T04:30:00Z'),
  business_date: '2026-10-05',
});

describe('add-data-export - the table exports (task 1.6)', () => {
  it('inserts a row and finds it by id for its requester only', async () => {
    const row = entry(userId);
    const created = new Date('2026-10-05T04:30:00Z');
    await runner.run((tx) => repository.insert(tx, row, created));
    const found = await runner.run((tx) => repository.findOf(tx, row.id, userId));
    expect(found).toMatchObject({
      id: row.id,
      requested_by_user_id: userId,
      kind: ExportKind.LIST,
      key: 'customers',
      format: ExportFormat.CSV,
      query: { q: 'Ma Hnin' },
      language: 2,
      row_count: 5001,
      error_params: null,
      business_date: '2026-10-05',
    });
    expect(found?.created_at.toISOString()).toBe('2026-10-05T04:30:00.000Z');
    expect(await runner.run((tx) => repository.findOf(tx, row.id, otherUserId))).toBeNull();
    expect((await runner.run((tx) => repository.findById(tx, row.id)))?.id).toBe(row.id);
  });

  it('stores the numeric context of a failure', async () => {
    const row = entry(userId);
    await runner.run(async (tx) => {
      await repository.insert(tx, row, new Date('2026-10-05T04:30:00Z'));
      await repository.setErrorParams(tx, row.id, { row_count: 50_001, max_rows: 50_000 });
    });
    const found = await runner.run((tx) => repository.findById(tx, row.id));
    expect(found?.error_params).toStrictEqual({ row_count: 50_001, max_rows: 50_000 });
  });

  it('deletes the rows created before the clock and keeps the others', async () => {
    const old = entry(userId);
    const fresh = entry(userId);
    await runner.run(async (tx) => {
      await repository.insert(tx, old, new Date('2026-10-04T04:29:59Z'));
      await repository.insert(tx, fresh, new Date('2026-10-04T04:30:00Z'));
    });
    const before = new Date('2026-10-04T04:30:00Z');
    const count = await runner.run((tx) => repository.deleteBefore(tx, before));
    expect(count).toBeGreaterThanOrEqual(1);
    expect(await runner.run((tx) => repository.findById(tx, old.id))).toBeNull();
    expect((await runner.run((tx) => repository.findById(tx, fresh.id)))?.id).toBe(fresh.id);
  });

  it('reads the user and the employee of a requester', async () => {
    const requester = await runner.run((tx) => repository.requesterOf(tx, userId));
    expect(requester).toMatchObject({ user_status: 1, employee_status: 1 });
    expect(requester?.employee_id).toMatch(/^[0-9a-f-]{36}$/);
    expect(await runner.run((tx) => repository.requesterOf(tx, randomUUID()))).toBeNull();
  });

  it('stores a poster with its size code, no key and no row count', async () => {
    const row = {
      ...entry(userId),
      kind: ExportKind.BOOKING_QR_POSTER,
      key: null,
      format: ExportFormat.PDF,
      branch_id: branchId,
      size: ExportSize.A6,
      row_count: null,
    };
    await runner.run((tx) => repository.insert(tx, row, new Date('2026-10-05T04:30:00Z')));
    const found = await runner.run((tx) => repository.findById(tx, row.id));
    expect(found).toMatchObject({ kind: 3, key: null, format: 3, size: 2, row_count: null });
  });

  it.each([
    ['a kind', { kind: 9 }],
    ['a kind as text', { kind: 'list' }],
    ['a format', { format: 9 }],
    ['a language', { language: 3 }],
    ['a size', { size: 3 }],
    [
      'a business date that is not the Myanmar date of requested_at',
      { business_date: '2026-10-06' },
    ],
  ])('refuses %s the spec does not list', async (_name, bad) => {
    const row = { ...entry(userId), ...bad };
    await expect(
      runner.run((tx) => repository.insert(tx, row as unknown as NewExport, new Date())),
    ).rejects.toThrow();
  });
});
