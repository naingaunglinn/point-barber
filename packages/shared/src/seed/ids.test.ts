import { describe, expect, it } from 'vitest';

import { REFUND_DAMAGED_REASON_ID, REFUND_DAMAGED_REASON_NAMES } from './ids.js';

// add-product-lines task 1.2 — the id is written to production databases and named by the default of a
// setting, so a change of it is a decision, not a refactor (design D3).
describe('add-product-lines · base-seed ids', () => {
  it('REFUND_DAMAGED_REASON_ID is pinned', () => {
    expect(REFUND_DAMAGED_REASON_ID).toBe('c7ee0b1c-33f8-7f3e-8068-22b664f6b3ae');
  });

  it('is a UUID of version 7', () => {
    expect(REFUND_DAMAGED_REASON_ID).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
  });

  it('the seeded names are the words of P6-RULE-07', () => {
    expect(REFUND_DAMAGED_REASON_NAMES).toStrictEqual({
      name_mm: 'ပျက်စီး — customer ပြန်ပေး',
      name_en: 'Damaged — customer return',
    });
  });
});
