import { describe, expect, it } from 'vitest';

import { CurrentCompany } from '../../people/index.js';
import { CompanyRepository } from '../../people/repositories/company.repository.js';
import {
  type AdjustmentReasonRow,
  StockAdjustmentReasonsRepository,
} from '../repositories/stock-adjustment-reasons.repository.js';
import { AdjustmentReasons } from './adjustment-reasons.js';

// add-product-catalogue task 6.3 — `AdjustmentReasons.find` (design D1): a reason found, an unknown or
// malformed id → null, and a disabled reason returned with its status (a reason is never archived).
const COMPANY = '0198c0de-0000-7000-8000-0000000000c1';
const LOST = '0198c0de-0000-7000-8000-0000000000d2';

const row = (over: Partial<AdjustmentReasonRow> = {}): AdjustmentReasonRow => ({
  id: LOST,
  name_mm: 'ပျောက်',
  name_en: 'Lost',
  sort_order: 2,
  status: 1,
  updated_at: new Date('2026-09-01T00:00:00Z'),
  ...over,
});

class FakeReasons extends StockAdjustmentReasonsRepository {
  readonly asked: string[] = [];
  constructor(private readonly rows: readonly AdjustmentReasonRow[]) {
    super();
  }
  override find(_db: unknown, companyId: string, id: string): Promise<AdjustmentReasonRow | null> {
    this.asked.push(`${companyId}:${id}`);
    return Promise.resolve(this.rows.find((candidate) => candidate.id === id) ?? null);
  }
}
class FakeCompany extends CurrentCompany {
  constructor() {
    // The repository is never reached: `id` is answered here.
    super(Object.create(CompanyRepository.prototype));
  }
  override id(): Promise<string> {
    return Promise.resolve(COMPANY);
  }
}

const reasons = (rows: readonly AdjustmentReasonRow[]) => {
  const repository = new FakeReasons(rows);
  return {
    repository,
    reasons: new AdjustmentReasons(repository, new FakeCompany()),
  };
};
type Db = Parameters<StockAdjustmentReasonsRepository['find']>[0];
const db = { $queryRaw: () => Promise.resolve([]) } as unknown as Db;

describe('add-product-catalogue 6.3 — AdjustmentReasons.find', () => {
  it('a reason of the company is found with its names and status', async () => {
    const { reasons: r, repository } = reasons([row()]);
    expect(await r.find(db, LOST)).toStrictEqual({
      id: LOST,
      name_mm: 'ပျောက်',
      name_en: 'Lost',
      status: 1,
    });
    expect(repository.asked).toStrictEqual([`${COMPANY}:${LOST}`]);
  });

  it('an unknown id is null; a malformed id is null without asking the repository', async () => {
    const { reasons: r, repository } = reasons([row()]);
    expect(await r.find(db, '0198c0de-0000-7000-8000-0000000000ff')).toBeNull();
    expect(await r.find(db, 'not-a-uuid')).toBeNull();
    expect(repository.asked).toHaveLength(1);
  });

  it('a disabled reason is returned with status 0', async () => {
    const { reasons: r } = reasons([row({ status: 0 })]);
    expect(await r.find(db, LOST)).toMatchObject({ id: LOST, status: 0 });
  });
});
