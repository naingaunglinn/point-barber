import { randomUUID } from 'node:crypto';

import { DiscountRequestStatus, DiscountType, ErrorCode } from '@point/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/common/database/prisma.service.js';
import { TransactionRunner } from '../src/common/database/transaction-runner.js';
import { ProblemException } from '../src/common/http/problem.exception.js';
import {
  type NewDiscountRequest,
  DiscountRequestsRepository,
} from '../src/modules/sales/repositories/discount-requests.repository.js';
import { SaleItemsRepository } from '../src/modules/sales/repositories/sale-items.repository.js';
import { catalogueBuilder } from './helpers/catalogue.js';
import { type FreshDatabase, freshDatabase } from './helpers/databases.js';
import { createBranch, createPerson, testCompany } from './helpers/people.js';
import { type TestApp, startTestApp } from './helpers/test-app.js';

// add-discount-requests tasks 1.4 and 1.5 — `DiscountRequestsRepository` against PostgreSQL 16 with the
// real migrations (CG-TEST-04): the DB checks, the partial unique index and its mapped 409, the locks,
// the decision columns, and that no method deletes a row (D-DAT-05); `SaleItemsRepository.ofSale` reads
// `created_at` as `insertServiceLine` wrote it (D4). On a fresh copy of the migrated database.
let db: FreshDatabase;
let t: TestApp;
let prisma: PrismaService;
let runner: TransactionRunner;
let requests: DiscountRequestsRepository;
let items: SaleItemsRepository;
let ids: { branch: string; requester: string; decider: string; employee: string };

beforeAll(async () => {
  db = await freshDatabase();
  t = await startTestApp({ databaseUrl: db.url });
  prisma = t.app.get(PrismaService);
  runner = t.app.get(TransactionRunner);
  requests = t.app.get(DiscountRequestsRepository);
  items = t.app.get(SaleItemsRepository);
  const companyId = await testCompany(prisma);
  const branch = await createBranch(prisma, companyId);
  const requester = await createPerson(prisma, companyId);
  const decider = await createPerson(prisma, companyId);
  ids = {
    branch,
    requester: requester.userId,
    decider: decider.userId,
    employee: requester.employeeId,
  };
});
afterAll(async () => {
  await t.close();
  await db.drop();
});

const NOW = new Date('2026-10-05T10:42:00+06:30');

async function newSale(): Promise<string> {
  const id = randomUUID();
  await prisma.sales.create({
    data: { id, client_request_id: randomUUID(), branch_id: ids.branch },
  });
  return id;
}

const percentOf = (
  saleId: string,
  members: Partial<NewDiscountRequest> = {},
): NewDiscountRequest => ({
  id: randomUUID(),
  sale_id: saleId,
  requested_by_user_id: ids.requester,
  requested_at: NOW,
  discount_type: DiscountType.PERCENT,
  discount_percent: 10,
  discount_amount: null,
  reason: 'Regular customer, waited 20 minutes',
  ...members,
});

async function errorOf(work: () => Promise<unknown>): Promise<unknown> {
  try {
    await work();
  } catch (error) {
    return error;
  }
  throw new Error('expected a failure');
}

/** The message and the driver details of a database error, to name the constraint it hit. */
const detailOf = (error: unknown): string =>
  `${(error as Error).message} ${JSON.stringify((error as { meta?: unknown }).meta ?? {})}`;

describe('DiscountRequestsRepository.insert and findById', () => {
  it('stores a PENDING request with its value, reason and time', async () => {
    const sale = await newSale();
    const row = await runner.run((tx) => requests.insert(tx, percentOf(sale)));
    expect(row).toMatchObject({
      sale_id: sale,
      status: DiscountRequestStatus.PENDING,
      discount_type: DiscountType.PERCENT,
      discount_percent: 10,
      discount_amount: null,
      decided_by_user_id: null,
      decided_at: null,
      decision_note: null,
    });
    expect(row.requested_at).toEqual(NOW);
    expect(await requests.findById(prisma, row.id)).toEqual(row);
  });

  it('keeps an AMOUNT request as a bigint', async () => {
    const sale = await newSale();
    const row = await runner.run((tx) =>
      requests.insert(
        tx,
        percentOf(sale, {
          discount_type: DiscountType.AMOUNT,
          discount_percent: null,
          discount_amount: 1000n,
        }),
      ),
    );
    expect(row.discount_amount).toBe(1000n);
  });

  it('findById of an unknown id is null', async () => {
    expect(await requests.findById(prisma, randomUUID())).toBeNull();
  });
});

describe('the database checks behind the repository', () => {
  it.each([
    ['percent 0', { discount_percent: 0 }, 'discount_requests_value_chk'],
    ['percent 101', { discount_percent: 101 }, 'discount_requests_value_chk'],
    ['both values', { discount_amount: 500n }, 'discount_requests_value_chk'],
    ['type 3', { discount_type: 3 }, 'discount_requests_type_chk'],
    ['a blank reason', { reason: '   ' }, 'discount_requests_reason_chk'],
  ])('%s hits %s', async (_name, members, constraint) => {
    const sale = await newSale();
    const error = await errorOf(() =>
      runner.run((tx) =>
        requests.insert(tx, percentOf(sale, members as Partial<NewDiscountRequest>)),
      ),
    );
    expect(detailOf(error)).toContain(constraint);
  });

  it('an AMOUNT request needs an amount above 0 and no percent', async () => {
    const sale = await newSale();
    const error = await errorOf(() =>
      runner.run((tx) =>
        requests.insert(
          tx,
          percentOf(sale, {
            discount_type: DiscountType.AMOUNT,
            discount_percent: null,
            discount_amount: 0n,
          }),
        ),
      ),
    );
    expect(detailOf(error)).toContain('discount_requests_value_chk');
  });

  it('discount_requests_decision_chk: APPROVED without a decider, PENDING with one', async () => {
    const sale = await newSale();
    const row = await runner.run((tx) => requests.insert(tx, percentOf(sale)));
    const approvedWithout = await errorOf(() =>
      prisma.discount_requests.update({ where: { id: row.id }, data: { status: 2 } }),
    );
    expect(detailOf(approvedWithout)).toContain('discount_requests_decision_chk');
    const pendingWith = await errorOf(() =>
      prisma.discount_requests.update({
        where: { id: row.id },
        data: { decided_by_user_id: ids.decider, decided_at: NOW },
      }),
    );
    expect(detailOf(pendingWith)).toContain('discount_requests_decision_chk');
  });
});

describe('one PENDING request per sale', () => {
  it('a second PENDING row → 409 discount_request_pending, and the first stays', async () => {
    const sale = await newSale();
    const first = await runner.run((tx) => requests.insert(tx, percentOf(sale)));
    const error = await errorOf(() => runner.run((tx) => requests.insert(tx, percentOf(sale))));
    expect(error).toBeInstanceOf(ProblemException);
    expect(error).toMatchObject({ code: ErrorCode.DISCOUNT_REQUEST_PENDING, status: 409 });
    expect(await prisma.discount_requests.count({ where: { sale_id: sale } })).toBe(1);
    expect((await requests.findById(prisma, first.id))?.status).toBe(DiscountRequestStatus.PENDING);
  });

  it('two connections inserting together → one row, one 409', async () => {
    const sale = await newSale();
    const results = await Promise.allSettled([
      runner.run((tx) => requests.insert(tx, percentOf(sale))),
      runner.run((tx) => requests.insert(tx, percentOf(sale))),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const refused = results.filter((r) => r.status === 'rejected');
    expect(refused).toHaveLength(1);
    expect((refused[0] as PromiseRejectedResult).reason).toMatchObject({
      code: ErrorCode.DISCOUNT_REQUEST_PENDING,
      status: 409,
    });
    expect(await prisma.discount_requests.count({ where: { sale_id: sale } })).toBe(1);
  });

  it('after the first is cancelled a new PENDING row is allowed; decided rows do not block', async () => {
    const sale = await newSale();
    const first = await runner.run((tx) => requests.insert(tx, percentOf(sale)));
    await runner.run((tx) => requests.setCancelled(tx, first.id, NOW));
    const second = await runner.run((tx) => requests.insert(tx, percentOf(sale)));
    await runner.run((tx) =>
      requests.setDecision(tx, second.id, {
        status: DiscountRequestStatus.REJECTED,
        decided_by_user_id: ids.decider,
        decided_at: NOW,
        decision_note: 'Not today',
      }),
    );
    const third = await runner.run((tx) => requests.insert(tx, percentOf(sale)));
    expect(third.status).toBe(DiscountRequestStatus.PENDING);
    expect(await prisma.discount_requests.count({ where: { sale_id: sale } })).toBe(3);
  });
});

describe('setDecision and setCancelled', () => {
  it('approve writes the decision columns together', async () => {
    const sale = await newSale();
    const row = await runner.run((tx) => requests.insert(tx, percentOf(sale)));
    const decidedAt = new Date('2026-10-05T10:45:00+06:30');
    const approved = await runner.run((tx) =>
      requests.setDecision(tx, row.id, {
        status: DiscountRequestStatus.APPROVED,
        decided_by_user_id: ids.decider,
        decided_at: decidedAt,
        decision_note: null,
      }),
    );
    expect(approved).toMatchObject({
      status: DiscountRequestStatus.APPROVED,
      decided_by_user_id: ids.decider,
      decision_note: null,
    });
    expect(approved.decided_at).toEqual(decidedAt);
  });

  it('reject keeps the note', async () => {
    const sale = await newSale();
    const row = await runner.run((tx) => requests.insert(tx, percentOf(sale)));
    const rejected = await runner.run((tx) =>
      requests.setDecision(tx, row.id, {
        status: DiscountRequestStatus.REJECTED,
        decided_by_user_id: ids.decider,
        decided_at: NOW,
        decision_note: 'Not today, ask the owner',
      }),
    );
    expect(rejected).toMatchObject({
      status: DiscountRequestStatus.REJECTED,
      decision_note: 'Not today, ask the owner',
    });
  });

  it('cancel sets status 0 and leaves the decision columns empty', async () => {
    const sale = await newSale();
    const row = await runner.run((tx) => requests.insert(tx, percentOf(sale)));
    const cancelled = await runner.run((tx) => requests.setCancelled(tx, row.id, NOW));
    expect(cancelled).toMatchObject({
      status: DiscountRequestStatus.CANCELLED,
      decided_by_user_id: null,
      decided_at: null,
    });
  });
});

describe('the locks', () => {
  it('lockById returns the row, null for an unknown id', async () => {
    const sale = await newSale();
    const row = await runner.run((tx) => requests.insert(tx, percentOf(sale)));
    expect(await runner.run((tx) => requests.lockById(tx, row.id))).toEqual(row);
    expect(await runner.run((tx) => requests.lockById(tx, randomUUID()))).toBeNull();
  });

  it('lockPendingOfSale returns the PENDING row only', async () => {
    const sale = await newSale();
    expect(await runner.run((tx) => requests.lockPendingOfSale(tx, sale))).toBeNull();
    const row = await runner.run((tx) => requests.insert(tx, percentOf(sale)));
    expect(await runner.run((tx) => requests.lockPendingOfSale(tx, sale))).toEqual(row);
    await runner.run((tx) => requests.setCancelled(tx, row.id, NOW));
    expect(await runner.run((tx) => requests.lockPendingOfSale(tx, sale))).toBeNull();
  });

  it('a second transaction waits for the row lock until the first commits', async () => {
    const sale = await newSale();
    const row = await runner.run((tx) => requests.insert(tx, percentOf(sale)));
    const order: string[] = [];
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let locked: () => void = () => undefined;
    const firstLocked = new Promise<void>((resolve) => {
      locked = resolve;
    });
    const first = runner.run(async (tx) => {
      await requests.lockById(tx, row.id);
      locked();
      await held;
      order.push('first commits');
    });
    await firstLocked;
    const second = runner.run(async (tx) => {
      await requests.lockById(tx, row.id);
      order.push('second locks');
    });
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(order).toEqual([]);
    release();
    await Promise.all([first, second]);
    expect(order).toEqual(['first commits', 'second locks']);
  });
});

describe('pendingOrAppliedOfSale', () => {
  it('finds the PENDING request, then the applied approval, then nothing', async () => {
    const sale = await newSale();
    expect(await requests.pendingOrAppliedOfSale(prisma, sale)).toBeNull();
    const row = await runner.run((tx) => requests.insert(tx, percentOf(sale)));
    expect(await requests.pendingOrAppliedOfSale(prisma, sale)).toEqual(row);

    const approved = await runner.run((tx) =>
      requests.setDecision(tx, row.id, {
        status: DiscountRequestStatus.APPROVED,
        decided_by_user_id: ids.decider,
        decided_at: NOW,
        decision_note: null,
      }),
    );
    // Approved but not applied (the sale does not point at it): not a source.
    expect(await requests.pendingOrAppliedOfSale(prisma, sale)).toBeNull();
    await prisma.sales.update({ where: { id: sale }, data: { discount_request_id: row.id } });
    expect(await requests.pendingOrAppliedOfSale(prisma, sale)).toEqual(approved);
    // Removed from the sale: the row stays APPROVED and is no source any more.
    await prisma.sales.update({ where: { id: sale }, data: { discount_request_id: null } });
    expect(await requests.pendingOrAppliedOfSale(prisma, sale)).toBeNull();
  });

  it('a cancelled request is no source', async () => {
    const sale = await newSale();
    const row = await runner.run((tx) => requests.insert(tx, percentOf(sale)));
    await runner.run((tx) => requests.setCancelled(tx, row.id, NOW));
    expect(await requests.pendingOrAppliedOfSale(prisma, sale)).toBeNull();
  });
});

describe('no row is deleted (D-DAT-05)', () => {
  it('the repository has no delete or remove method', () => {
    const methods = Object.getOwnPropertyNames(DiscountRequestsRepository.prototype);
    expect(methods.filter((name) => /delete|remove|destroy|purge/i.test(name))).toEqual([]);
  });
});

describe('SaleItemsRepository.ofSale reads created_at (task 1.4)', () => {
  it('returns the instant insertServiceLine wrote', async () => {
    const sale = await newSale();
    const catalogue = await catalogueBuilder(prisma);
    const category = await catalogue.category({ name_mm: 'DR cat', sort_order: 1 });
    const service = await catalogue.service({
      category_id: category,
      name_mm: 'DR haircut',
      sold_at: [{ branch_id: ids.branch, duration_minutes: 30 }],
    });
    const at = new Date('2026-10-05T10:15:00.123+06:30');
    const line = await runner.run((tx) =>
      items.insertServiceLine(tx, {
        id: randomUUID(),
        sale_id: sale,
        service_id: service,
        performed_by_employee_id: ids.employee,
        description_mm: 'DR haircut',
        description_en: null,
        price_amount: 8000n,
        added_reason: null,
        at,
      }),
    );
    expect(line.created_at).toEqual(at);
    const [read] = await items.ofSale(prisma, sale);
    expect(read?.created_at).toEqual(at);
    expect(read?.id).toBe(line.id);
    await catalogue.cleanup();
  });
});
