import { describe, expect, it } from 'vitest';

import { countKeys } from './count.keys';

// add-stock-counts task 6.1 — design D13: the keys `['stock-counts', filters]`, `['stock-count', id]` and
// `['stock-count-review', id, filter]`, each a prefix of the one that invalidates it.
describe('countKeys', () => {
  it('the list, one count and its review use the keys of design D13', () => {
    expect(countKeys.page({ status: [1] }, 25, null)).toStrictEqual([
      'stock-counts',
      { status: [1] },
      25,
      null,
    ]);
    expect(countKeys.one('c1')).toStrictEqual(['stock-count', 'c1']);
    expect(countKeys.review('c1', 'different')).toStrictEqual([
      'stock-count-review',
      'c1',
      'different',
    ]);
  });

  it('a key starts with the key that invalidates it', () => {
    expect(countKeys.page({}, 25, 'x').slice(0, 1)).toStrictEqual(countKeys.list);
    expect(countKeys.one('c1').slice(0, 1)).toStrictEqual(countKeys.oneAll);
    expect(countKeys.review('c1', 'all').slice(0, 2)).toStrictEqual(countKeys.reviewOf('c1'));
  });
});
