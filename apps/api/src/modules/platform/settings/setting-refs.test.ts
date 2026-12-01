import { describe, expect, it } from 'vitest';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { SettingRefs, refTableOf } from './setting-refs.js';

// add-product-lines design D10 — the port of the `ref:<table>` setting types: a registered check decides,
// a refusal is 400 `validation` at `value` with the owner's issue code, and a `ref:` type without a check
// stops the start.
const tx = {} as Tx;
const ENTRY = { type: 'ref:stock_adjustment_reasons' } as const;
const ID = '0199a3f2-0000-7000-8014-000000000003';

const refused = async (promise: Promise<void>) => {
  const error = await promise.then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(ProblemException);
  return error as ProblemException;
};

describe('refTableOf', () => {
  it('names the table of a ref: type and nothing for any other type', () => {
    expect(refTableOf('ref:stock_adjustment_reasons')).toBe('stock_adjustment_reasons');
    for (const type of ['number', 'uuid', 'json', 'text_mm_en', 'choice', 'boolean'])
      expect(refTableOf(type)).toBeNull();
  });
});

describe('SettingRefs', () => {
  it('lets a value pass when the registered check says true', async () => {
    const refs = new SettingRefs();
    const seen: string[] = [];
    refs.register(
      'stock_adjustment_reasons',
      (_tx, id) => {
        seen.push(id);
        return Promise.resolve(true);
      },
      'reason_inactive',
    );
    await expect(refs.assertAllowed(tx, ENTRY, ID)).resolves.toBeUndefined();
    expect(seen).toStrictEqual([ID]);
  });

  it('refuses with 400 validation at value and the registered issue code when the check says false', async () => {
    const refs = new SettingRefs();
    refs.register('stock_adjustment_reasons', () => Promise.resolve(false), 'reason_inactive');
    const problem = await refused(refs.assertAllowed(tx, ENTRY, ID));
    expect([problem.code, problem.status, problem.options.errors]).toStrictEqual([
      'validation',
      400,
      [{ field: 'value', code: 'reason_inactive' }],
    ]);
  });

  it('refuses a value that is not a string without asking the check', async () => {
    const refs = new SettingRefs();
    refs.register('stock_adjustment_reasons', () => Promise.resolve(true), 'reason_inactive');
    await refused(refs.assertAllowed(tx, ENTRY, 12));
  });

  it('does nothing for a type that is no ref:', async () => {
    await expect(
      new SettingRefs().assertAllowed(tx, { type: 'uuid' }, ID),
    ).resolves.toBeUndefined();
  });

  it('a table registered twice is a programming error', () => {
    const refs = new SettingRefs();
    refs.register('stock_adjustment_reasons', () => Promise.resolve(true), 'reason_inactive');
    expect(() =>
      refs.register('stock_adjustment_reasons', () => Promise.resolve(true), 'reason_inactive'),
    ).toThrow('registered twice');
  });

  it('a ref: key in settings.json without a check stops the start', () => {
    const refs = new SettingRefs();
    expect(() => refs.assertComplete()).toThrow('stock.refund_damaged_reason_id');
    refs.register('stock_adjustment_reasons', () => Promise.resolve(true), 'reason_inactive');
    expect(() => refs.assertComplete()).not.toThrow();
  });
});
