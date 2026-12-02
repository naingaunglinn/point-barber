import { describe, expect, it } from 'vitest';

import { CompanyRepository } from '../../people/repositories/company.repository.js';
import { CurrentCompany } from '../../people/index.js';
import { type ProductRow, ProductsRepository } from '../repositories/products.repository.js';
import { ProductCatalog } from './product-catalog.js';

// add-product-catalogue task 6.3 — `ProductCatalog.find` (design D1): a product found, an unknown or malformed
// id → null, and an archived row returned with its `archived_at`.
const COMPANY = '0198c0de-0000-7000-8000-0000000000c1';
const POMADE = '0198c0de-0000-7000-8000-0000000000a1';
const ARCHIVED_AT = new Date('2026-10-01T00:00:00Z');

const row = (over: Partial<ProductRow> = {}): ProductRow => ({
  id: POMADE,
  category_id: '0198c0de-0000-7000-8000-0000000000b1',
  name_mm: 'ပိုမိတ်',
  name_en: 'Pomade',
  sku: 'PMD-001',
  is_sellable: true,
  sell_price_amount: 12000n,
  default_low_stock_threshold: 3,
  status: 1,
  archived_at: null,
  created_at: new Date('2026-09-01T00:00:00Z'),
  updated_at: new Date('2026-09-01T00:00:00Z'),
  category_name_mm: 'ဆံပင်ပုံသွင်း',
  category_name_en: 'Styling',
  ...over,
});

class FakeProducts extends ProductsRepository {
  readonly asked: string[] = [];
  constructor(private readonly rows: readonly ProductRow[]) {
    super();
  }
  override find(_db: unknown, companyId: string, id: string): Promise<ProductRow | null> {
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

const catalog = (rows: readonly ProductRow[]) => {
  const repository = new FakeProducts(rows);
  return {
    repository,
    catalog: new ProductCatalog(repository, new FakeCompany()),
  };
};
type Db = Parameters<ProductsRepository['find']>[0];
const db = { $queryRaw: () => Promise.resolve([]) } as unknown as Db;

describe('add-product-catalogue 6.3 — ProductCatalog.find', () => {
  it('a product of the company is found with the members the later changes read', async () => {
    const { catalog: c, repository } = catalog([row()]);
    expect(await c.find(db, POMADE)).toStrictEqual({
      id: POMADE,
      category_id: '0198c0de-0000-7000-8000-0000000000b1',
      name_mm: 'ပိုမိတ်',
      name_en: 'Pomade',
      sku: 'PMD-001',
      is_sellable: true,
      sell_price_amount: 12000n,
      default_low_stock_threshold: 3,
      status: 1,
      archived_at: null,
    });
    expect(repository.asked).toStrictEqual([`${COMPANY}:${POMADE}`]);
  });

  it('an unknown id is null; a malformed id is null without asking the repository', async () => {
    const { catalog: c, repository } = catalog([row()]);
    expect(await c.find(db, '0198c0de-0000-7000-8000-0000000000ff')).toBeNull();
    expect(await c.find(db, 'not-a-uuid')).toBeNull();
    expect(repository.asked).toHaveLength(1);
  });

  it('an archived product is returned with its archived_at', async () => {
    const { catalog: c } = catalog([row({ archived_at: ARCHIVED_AT })]);
    expect(await c.find(db, POMADE)).toMatchObject({ id: POMADE, archived_at: ARCHIVED_AT });
  });
});
