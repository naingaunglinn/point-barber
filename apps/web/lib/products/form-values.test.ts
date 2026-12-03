import { describe, expect, it } from 'vitest';

import { productOf } from '../../test/catalogue-fixtures';
import {
  SALE,
  createBody,
  createFormSchema,
  emptyProductValues,
  isUnchanged,
  productValues,
  updateBody,
  updateFormSchema,
} from './form-values';

// add-product-catalogue tasks 7.5 — the product form's values and the bodies they become (P6.PRD.03 / 05 ·
// design D8 · D11b): Save sends only the changed members and `expected_updated_at`; the price is asked for and
// sent only while the product is sold to customers.

const UPDATED = '2026-10-01T09:00:00.000+06:30';
const CATEGORY = '0199a3f2-0000-7000-8011-000000000001';
const pomade = productValues(productOf('POMADE'));

describe('createBody', () => {
  it('sends a sold product with its price and leaves the blank optional members out', () => {
    expect(
      createBody({
        ...emptyProductValues(),
        category_id: CATEGORY,
        name_mm: 'ဆံပင်ဖယောင်း',
        sell_price_amount: '10000',
      }),
    ).toStrictEqual({
      category_id: CATEGORY,
      name_mm: 'ဆံပင်ဖယောင်း',
      is_sellable: true,
      sell_price_amount: 10_000,
    });
  });

  it('Shop use sends no price even when one was typed before the choice', () => {
    const body = createBody({
      ...emptyProductValues(),
      category_id: CATEGORY,
      name_mm: 'ခေါင်းလျှော်ရည်',
      is_sellable: SALE.SHOP_USE,
      sell_price_amount: '5000',
      default_low_stock_threshold: '2',
    });
    expect(body).toStrictEqual({
      category_id: CATEGORY,
      name_mm: 'ခေါင်းလျှော်ရည်',
      is_sellable: false,
      default_low_stock_threshold: 2,
    });
  });
});

describe('updateBody', () => {
  it('sends the changed members and expected_updated_at only', () => {
    expect(
      updateBody({ ...pomade, default_low_stock_threshold: '4' }, pomade, UPDATED),
    ).toStrictEqual({
      default_low_stock_threshold: 4,
      expected_updated_at: UPDATED,
    });
    expect(isUnchanged(updateBody(pomade, pomade, UPDATED))).toBe(true);
  });

  it('a cleared English name, SKU or threshold is null', () => {
    expect(
      updateBody(
        { ...pomade, name_en: '', sku: ' ', default_low_stock_threshold: '' },
        pomade,
        UPDATED,
      ),
    ).toStrictEqual({
      name_en: null,
      sku: null,
      default_low_stock_threshold: null,
      expected_updated_at: UPDATED,
    });
  });

  it('Shop use sends is_sellable only; back to Sold sends the price with it', () => {
    const shop = { ...pomade, is_sellable: SALE.SHOP_USE };
    expect(updateBody(shop, pomade, UPDATED)).toStrictEqual({
      is_sellable: false,
      expected_updated_at: UPDATED,
    });
    const hairColour = productValues(productOf('HAIR_COLOUR_BLACK'));
    expect(
      updateBody(
        { ...hairColour, is_sellable: SALE.SOLD, sell_price_amount: '9000' },
        hairColour,
        UPDATED,
      ),
    ).toStrictEqual({ is_sellable: true, sell_price_amount: 9000, expected_updated_at: UPDATED });
  });
});

describe('the form schemas', () => {
  it('ask for a category and, while sold, a price', () => {
    const result = createFormSchema.safeParse({ ...emptyProductValues(), name_mm: 'x' });
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((issue) => issue.path.join('.')).sort()).toStrictEqual([
      'category_id',
      'sell_price_amount',
    ]);
  });

  it('a price of 0 is a price (D-PAY-03); 9,999.5 is refused by the API schema', () => {
    const ok = createFormSchema.safeParse({
      ...emptyProductValues(),
      category_id: CATEGORY,
      name_mm: 'x',
      sell_price_amount: '0',
    });
    expect(ok.success).toBe(true);
    const bad = createFormSchema.safeParse({
      ...emptyProductValues(),
      category_id: CATEGORY,
      name_mm: 'x',
      sell_price_amount: '9999.5',
    });
    expect(bad.error?.issues[0]?.path).toStrictEqual(['sell_price_amount']);
  });

  it('the edit schema parses the changed members', () => {
    const schema = updateFormSchema(pomade, UPDATED);
    expect(schema.parse({ ...pomade, name_mm: 'ပိုမိတ် အသစ်' })).toStrictEqual({
      name_mm: 'ပိုမိတ် အသစ်',
      expected_updated_at: UPDATED,
    });
  });
});
