import { describe, expect, it } from 'vitest';

import { maskedQuery } from './export-query.js';

// add-data-export task 2.4 - spec "A phone in the filter" (P8-RULE-20 · owner EX9 = B).
describe('maskedQuery', () => {
  it('writes a phone as *** and its last 3 digits, with or without spaces and a plus sign', () => {
    expect(maskedQuery({ q: '09 7712 3456' })).toStrictEqual({ q: '***456' });
    expect(maskedQuery({ q: '+95 9 7712 3456' })).toStrictEqual({ q: '***456' });
    expect(maskedQuery({ q: '09-7712-3456' })).toStrictEqual({ q: '***456' });
  });

  it('keeps a name, a date, a short number and a uuid as they are', () => {
    const query = {
      q: 'Ma Hnin',
      from: '2026-10-05',
      page: '12345',
      branch_id: 'a1b2c3d4-0000-4000-8000-000000000001',
    };
    expect(maskedQuery(query)).toStrictEqual(query);
  });

  it('masks inside a list and a nested object, and leaves numbers and booleans alone', () => {
    expect(
      maskedQuery({
        phones: ['0977123456', 'x'],
        nested: { phone: '09 7712 3456' },
        n: 5,
        b: true,
      }),
    ).toStrictEqual({ phones: ['***456', 'x'], nested: { phone: '***456' }, n: 5, b: true });
  });
});
