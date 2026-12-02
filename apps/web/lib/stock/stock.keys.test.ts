import { describe, expect, it } from 'vitest';

import { stockKeys } from './stock.keys';

// add-stock-levels-usage tasks 6.2 / 7.x — the keys of design D14: every list and invalidation takes its key
// from here, so the realtime `stock.changed` of part B3 and an own write reach the same queries.
describe('stockKeys', () => {
  it('the keys of design D14', () => {
    expect(stockKeys.levels).toStrictEqual(['stock-levels']);
    expect(stockKeys.movements).toStrictEqual(['stock-movements']);
    expect(stockKeys.movement('m1')).toStrictEqual(['stock-movement', 'm1']);
    expect(stockKeys.myUsages).toStrictEqual(['my-stock-usages']);
    expect(stockKeys.picker('b3', 'usage', 'sham', 'c1')).toStrictEqual([
      'product-picker',
      'b3',
      'usage',
      'sham',
      'c1',
    ]);
  });

  it('invalidating a list key reaches its version query and every list below it', () => {
    expect(stockKeys.version(stockKeys.movements)).toStrictEqual(['stock-movements', 'version']);
    expect(stockKeys.version(stockKeys.levels).slice(0, 1)).toStrictEqual([...stockKeys.levels]);
    expect(stockKeys.picker('b3', 'usage', '', '').slice(0, 1)).toStrictEqual([
      ...stockKeys.pickerAll,
    ]);
  });
});
