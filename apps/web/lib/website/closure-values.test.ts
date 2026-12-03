import { describe, expect, it } from 'vitest';

import { CLOSURES } from '../../test/website-fixtures';
import {
  closureValues,
  createBody,
  createFormSchema,
  emptyClosureValues,
  updateBody,
  updateFormSchema,
} from './closure-values';

// add-website-management task 7.5 — spec "A closure starts today or later, ends on or after its start and
// lasts at most 366 days" · "A closure is edited according to its state" (P8.WEB.06 / 07): the dialog's
// values, the bodies they become, and the messages the API's own schema puts at the fields.

const BRANCH = '0199a3f2-0000-7000-8001-0000000000b3';
const THINGYAN = {
  start_date: '2027-04-13',
  end_date: '2027-04-16',
  notice_mm: 'သင်္ကြန် ပိတ်ရက်',
  notice_en: 'Thingyan holidays',
};

describe('the closure dialog values', () => {
  it('Scenario: A new closure sends the dates and the notices, a blank English notice left out', () => {
    expect(createBody({ ...THINGYAN, notice_en: '  ' }, BRANCH)).toStrictEqual({
      branch_id: BRANCH,
      start_date: '2027-04-13',
      end_date: '2027-04-16',
      notice_mm: 'သင်္ကြန် ပိတ်ရက်',
    });
  });

  it('Scenario: An edit sends only the changed members and the updated_at it loaded', () => {
    const stored = closureValues(CLOSURES.current);
    expect(
      updateBody({ ...stored, end_date: '2026-10-05' }, stored, CLOSURES.current.updated_at),
    ).toStrictEqual({ end_date: '2026-10-05', expected_updated_at: CLOSURES.current.updated_at });
  });

  it('a cleared English notice is sent as null', () => {
    const stored = closureValues(CLOSURES.upcoming);
    expect(updateBody({ ...stored, notice_en: '' }, stored, 'T')).toStrictEqual({
      notice_en: null,
      expected_updated_at: 'T',
    });
  });
});

describe('the closure schema', () => {
  const messages = (values: Partial<ReturnType<typeof emptyClosureValues>>) => {
    const result = createFormSchema(BRANCH).safeParse({ ...THINGYAN, ...values });
    return result.success
      ? []
      : result.error.issues.map((issue) => [issue.path.join('.'), issue.message]);
  };

  it('Scenario: Thingyan passes', () => {
    expect(messages({})).toStrictEqual([]);
  });

  it('Scenario: the end before the start is refused at the end date', () => {
    expect(messages({ end_date: '2027-04-12' })).toStrictEqual([
      ['end_date', expect.stringContaining('end_before_start')],
    ]);
  });

  it.each([
    ['blank', '', false],
    ['300', 'က'.repeat(300), true],
    ['301', 'က'.repeat(301), false],
  ])('Scenario: the Myanmar notice at %s characters', (_name, text, accepted) => {
    expect(messages({ notice_mm: text }).length === 0).toBe(accepted);
  });

  it('Scenario: the English notice at 301 characters is refused', () => {
    expect(messages({ notice_en: 'a'.repeat(301) }).map(([path]) => path)).toStrictEqual([
      'notice_en',
    ]);
  });

  it('an edit that sends nothing but the updated_at is a valid body (the dialog then just closes)', () => {
    const stored = closureValues(CLOSURES.upcoming);
    expect(updateFormSchema(stored, CLOSURES.upcoming.updated_at).safeParse(stored).success).toBe(
      true,
    );
  });
});
