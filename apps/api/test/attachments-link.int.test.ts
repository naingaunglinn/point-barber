import { randomUUID } from 'node:crypto';

import { ErrorCode } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { Clock } from '../src/common/clock/clock.js';
import { AppConfig } from '../src/common/config/config.js';
import { TransactionRunner, type Tx } from '../src/common/database/transaction-runner.js';
import { RequestContext } from '../src/common/http/request-context.js';
import {
  type LinkTarget,
  Attachments,
  CompanyOfSettings,
  SingleImageFields,
} from '../src/modules/platform/index.js';
import { AttachmentsRepository } from '../src/modules/platform/repositories/attachments.repository.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-attachments-upload tasks 4.1 – 4.4 — `Attachments.link` and `Attachments.replace` (P8-RULE-03 · design D7 ·
// API-IDEM-06 · CG-TEST-03): the checks in their order, the first failing id, the caller's transaction, the
// count against `max` and two writers at the same moment. Called as the signed-in user of a request, inside a
// transaction of their own (no endpoint uses them yet). Monday 05/Oct/2026 10:20 AM; uploads at 10:05 AM.
const { users } = FIXTURE_IDS;
const AUNG = users.E004;
const MIN = users.E005;
const ZIN = users.E001;
const UNKNOWN = '0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e70';
const mmt = (local: string) => new Date(`${local}+06:30`);
const NOW = mmt('2026-10-05T10:20:00');

let s: SeededApp;
let attachments: Attachments;
let runner: TransactionRunner;
let companyId: string;
const E1 = randomUUID();
const E2 = randomUUID();

const asUser = <T>(userId: string, work: () => Promise<T>): Promise<T> =>
  RequestContext.run({ request_id: 'req-link', user_id: userId }, work);
const target = (over: Partial<LinkTarget> = {}): LinkTarget => ({
  entity_type: 'expenses',
  entity_id: E1,
  kinds: [1, 2],
  max: 5,
  ...over,
});
const link = (userId: string, ids: string[], over: Partial<LinkTarget> = {}) =>
  asUser(userId, () => runner.run((tx) => attachments.link(tx, ids, target(over))));
const row = (id: string) => s.prisma.attachments.findUniqueOrThrow({ where: { id } });

/** A staging row of `userId` uploaded at `at`; an entity row when `entity` is given. */
async function insert(
  userId: string,
  at = '2026-10-05T10:05:00',
  kind = 1,
  entity: { type: string; id: string } = { type: 'uploads', id: userId },
): Promise<string> {
  const id = randomUUID();
  await s.prisma.attachments.create({
    data: {
      id,
      company_id: companyId,
      entity_type: entity.type,
      entity_id: entity.id,
      kind,
      storage_key: `att/2026/10/${id}/original.pdf`,
      file_name: kind === 3 ? 'customers.csv' : 'receipt-bill.pdf',
      mime_type: kind === 3 ? 'text/csv' : 'application/pdf',
      size_bytes: 1_000n,
      uploaded_by_user_id: userId,
      uploaded_at: mmt(at),
    },
  });
  return id;
}
async function reason(
  promise: Promise<unknown>,
): Promise<{ status: number; code: string; context: unknown }> {
  try {
    await promise;
  } catch (error) {
    const problem = error as { status: number; code: string; options: { context?: unknown } };
    return { status: problem.status, code: problem.code, context: problem.options.context };
  }
  throw new Error('expected the call to throw');
}

beforeAll(async () => {
  s = await seededApp(NOW);
  attachments = s.app.get(Attachments);
  runner = s.app.get(TransactionRunner);
  companyId = (await s.prisma.companies.findFirstOrThrow({ select: { id: true } })).id;
}, 90_000);
afterAll(() => s.close());
afterEach(() => s.clock?.set(NOW));

describe('Attachments.link — the checks', () => {
  it('Scenario: A link — the row is the entity’s, no longer staging, and link returns its id', async () => {
    const r = await insert(AUNG);
    expect(await link(AUNG, [r])).toStrictEqual([r]);
    expect(await row(r)).toMatchObject({
      entity_type: 'expenses',
      entity_id: E1,
      deleted_at: null,
    });
  });

  it('Scenario: Linking again to the same entity returns [] and writes nothing', async () => {
    const r = await insert(AUNG);
    await link(AUNG, [r]);
    expect(await link(AUNG, [r])).toStrictEqual([]);
  });

  it('Scenario: An id that does not exist, and a removed one → not_found with the id', async () => {
    const gone = await insert(AUNG);
    await s.prisma.attachments.update({
      where: { id: gone },
      data: { deleted_at: NOW, deleted_by_user_id: AUNG },
    });
    for (const id of [UNKNOWN, gone]) {
      expect(await reason(link(AUNG, [id]))).toMatchObject({
        status: 422,
        code: ErrorCode.ATTACHMENT_INVALID,
        context: { attachment_id: id, reason: 'not_found' },
      });
    }
  });

  it('Scenario: Someone else’s staging file → not_yours, and it stays staging', async () => {
    const a = await insert(AUNG);
    expect(await reason(link(MIN, [a]))).toMatchObject({
      context: { attachment_id: a, reason: 'not_yours' },
    });
    expect(await row(a)).toMatchObject({ entity_type: 'uploads', entity_id: AUNG });
  });

  it('Scenario: A file already used → already_linked, and it stays on its entity', async () => {
    const r = await insert(AUNG);
    await link(AUNG, [r]);
    expect(await reason(link(AUNG, [r], { entity_id: E2 }))).toMatchObject({
      context: { attachment_id: r, reason: 'already_linked' },
    });
    expect((await row(r)).entity_id).toBe(E1);
  });

  it('Scenario: 24 hours to the second — valid at 10:04:59 the next day, expired at 10:05:00', async () => {
    const first = await insert(AUNG);
    const second = await insert(AUNG);
    s.clock?.set(mmt('2026-10-06T10:04:59'));
    expect(await link(AUNG, [first])).toStrictEqual([first]);
    s.clock?.set(mmt('2026-10-06T10:05:00'));
    expect(await reason(link(AUNG, [second]))).toMatchObject({
      context: { attachment_id: second, reason: 'expired' },
    });
  });

  it('Scenario: A kind the caller does not allow → type_not_allowed', async () => {
    const pdf = await insert(AUNG);
    const csv = await insert(AUNG, '2026-10-05T10:05:00', 3);
    expect(await reason(link(AUNG, [pdf], { kinds: [2] }))).toMatchObject({
      context: { attachment_id: pdf, reason: 'type_not_allowed' },
    });
    expect(await reason(link(AUNG, [csv], { kinds: [1, 2] }))).toMatchObject({
      context: { attachment_id: csv, reason: 'type_not_allowed' },
    });
  });

  it('Scenario: Too many — three ids and max 2 → too_many at the third, and the first two stay staging', async () => {
    const [r1, r2, r3] = [await insert(AUNG), await insert(AUNG), await insert(AUNG)] as [
      string,
      string,
      string,
    ];
    expect(
      await reason(link(AUNG, [r1, r2, r3], { max: 2, entity_id: randomUUID() })),
    ).toMatchObject({
      context: { attachment_id: r3, reason: 'too_many' },
    });
    for (const id of [r1, r2]) expect((await row(id)).entity_type).toBe('uploads');
  });

  it('Scenario: The cap counts what is already there — 19 live documents, max 20, two ids → too_many at the second', async () => {
    const entity = randomUUID();
    for (let n = 0; n < 19; n += 1)
      await insert(ZIN, '2026-10-05T10:05:00', 1, { type: 'employees', id: entity });
    const [r1, r2] = [await insert(AUNG), await insert(AUNG)] as [string, string];
    expect(
      await reason(
        link(AUNG, [r1, r2], { entity_type: 'employees', entity_id: entity, kinds: [1], max: 20 }),
      ),
    ).toMatchObject({ context: { attachment_id: r2, reason: 'too_many' } });
    expect((await row(r1)).entity_type).toBe('uploads');
  });

  it('Scenario: The first failing id is reported, in the order of ids', async () => {
    const old = await insert(AUNG, '2026-10-04T09:00:00');
    expect(await reason(link(AUNG, [old, UNKNOWN]))).toMatchObject({
      context: { attachment_id: old, reason: 'expired' },
    });
  });

  it('Scenario: The caller’s transaction decides — a rollback leaves the row staging', async () => {
    const r = await insert(AUNG);
    await asUser(AUNG, async () => {
      await expect(
        runner.run(async (tx) => {
          await attachments.link(tx, [r], target());
          throw new Error('rolled back');
        }),
      ).rejects.toThrow('rolled back');
    });
    expect(await row(r)).toMatchObject({ entity_type: 'uploads', entity_id: AUNG });
  });

  it('a call outside a request is refused', async () => {
    const r = await insert(AUNG);
    await expect(runner.run((tx) => attachments.link(tx, [r], target()))).rejects.toThrow(
      /signed-in request/,
    );
  });
});

describe('Attachments.link — two writers at the same moment', () => {
  it('Scenario: 19 live documents and two links of different files → exactly one wins, the count is never 21', async () => {
    const entity = randomUUID();
    for (let n = 0; n < 19; n += 1)
      await insert(ZIN, '2026-10-05T10:05:00', 1, { type: 'employees', id: entity });
    const [r1, r2] = [await insert(AUNG), await insert(AUNG)] as [string, string];
    const attempt = (id: string) =>
      link(AUNG, [id], { entity_type: 'employees', entity_id: entity, kinds: [1], max: 20 }).then(
        () => 'ok',
        (error: unknown) =>
          (error as { options: { context: { reason: string } } }).options.context.reason,
      );
    const results = await Promise.all([attempt(r1), attempt(r2)]);
    expect(results.sort()).toStrictEqual(['ok', 'too_many']);
    expect(
      await s.prisma.attachments.count({
        where: { entity_type: 'employees', entity_id: entity, deleted_at: null },
      }),
    ).toBe(20);
  });

  it('Scenario: two links of one file → exactly one succeeds, the other is already_linked', async () => {
    const r = await insert(AUNG);
    const attempt = (entity: string) =>
      link(AUNG, [r], { entity_id: entity }).then(
        () => 'ok',
        (error: unknown) =>
          (error as { options: { context: { reason: string } } }).options.context.reason,
      );
    expect((await Promise.all([attempt(E1), attempt(E2)])).sort()).toStrictEqual([
      'already_linked',
      'ok',
    ]);
  });
});

describe('Attachments.replace — a single-image field', () => {
  const COMPANY_TARGET = () => ({ entity_type: 'companies', entity_id: companyId });
  const replace = (userId: string, newId: string | null, field = 'company_logo') =>
    asUser(userId, () =>
      runner.run((tx) => attachments.replace(tx, COMPANY_TARGET(), field, newId)),
    );
  const live = () =>
    s.prisma.attachments.findMany({
      where: { entity_type: 'companies', entity_id: companyId, kind: 2, deleted_at: null },
    });

  afterEach(async () => {
    // hard-delete: CG-TEST-09 — the logos of one scenario must not reach the next
    await s.prisma.attachments.deleteMany({
      where: { entity_type: 'companies', entity_id: companyId },
    });
  });

  it('Scenario: The first logo, then a new logo replaces the old, then removing it', async () => {
    const a = await insert(ZIN, '2026-10-05T10:05:00', 2);
    await replace(ZIN, a);
    expect(await row(a)).toMatchObject({ entity_type: 'companies', entity_id: companyId });
    const b = await insert(ZIN, '2026-10-05T10:06:00', 2);
    await replace(ZIN, b);
    expect(await row(a)).toMatchObject({ deleted_at: NOW, deleted_by_user_id: null });
    expect((await live()).map((found) => found.id)).toStrictEqual([b]);
    await replace(ZIN, null);
    expect(await row(b)).toMatchObject({ deleted_at: NOW, deleted_by_user_id: null });
    expect(await live()).toStrictEqual([]);
  });

  it('Scenario: The same file again writes nothing', async () => {
    const a = await insert(ZIN, '2026-10-05T10:05:00', 2);
    await replace(ZIN, a);
    await replace(ZIN, a);
    expect((await live()).map((found) => found.id)).toStrictEqual([a]);
    expect((await row(a)).deleted_at).toBeNull();
  });

  it('Scenario: A bad new file keeps the old one — a document (kind 1) is type_not_allowed', async () => {
    const b = await insert(ZIN, '2026-10-05T10:05:00', 2);
    await replace(ZIN, b);
    const doc = await insert(ZIN, '2026-10-05T10:06:00', 1);
    expect(await reason(replace(ZIN, doc))).toMatchObject({
      context: { attachment_id: doc, reason: 'type_not_allowed' },
    });
    expect((await live()).map((found) => found.id)).toStrictEqual([b]);
  });

  it('Scenario: Two replaces at once → one live logo, the other file and the old one are deleted', async () => {
    const a = await insert(ZIN, '2026-10-05T10:05:00', 2);
    await replace(ZIN, a);
    const [b, c] = [
      await insert(ZIN, '2026-10-05T10:06:00', 2),
      await insert(ZIN, '2026-10-05T10:06:00', 2),
    ] as [string, string];
    await Promise.all([replace(ZIN, b), replace(ZIN, c)]);
    expect(await live()).toHaveLength(1);
    expect((await row(a)).deleted_at).not.toBeNull();
  });

  it('Scenario: Two single-image fields on one entity never block each other', async () => {
    // The registry of the app is frozen after start-up: a local one with two fields of a test entity type.
    const fields = new SingleImageFields();
    const entity = randomUUID();
    const currentOf = (name: string) => async (tx: Tx) =>
      (
        await tx.attachments.findFirst({
          where: {
            entity_type: 'test_items',
            entity_id: entity,
            kind: 2,
            deleted_at: null,
            file_name: name,
          },
          select: { id: true },
        })
      )?.id ?? null;
    for (const field of ['test_front', 'test_back']) {
      fields.register({
        field,
        member: field,
        entity_type: 'test_items',
        current: currentOf(field),
      });
    }
    const local = new Attachments(
      s.app.get(AttachmentsRepository),
      s.app.get(Clock),
      s.app.get(AppConfig),
      s.app.get(CompanyOfSettings),
      fields,
    );
    const front = await insert(ZIN, '2026-10-05T10:05:00', 2, { type: 'test_items', id: entity });
    await s.prisma.attachments.update({ where: { id: front }, data: { file_name: 'test_front' } });
    const back = await insert(ZIN, '2026-10-05T10:06:00', 2);
    await asUser(ZIN, () =>
      runner.run((tx) =>
        local.replace(tx, { entity_type: 'test_items', entity_id: entity }, 'test_back', back),
      ),
    );
    expect(await row(back)).toMatchObject({ entity_type: 'test_items', entity_id: entity });
    expect((await row(front)).deleted_at).toBeNull();
  });
});
