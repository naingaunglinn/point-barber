import { describe, expect, it } from 'vitest';

import { employeeOf } from '../../test/employee-fixtures';
import { RATING_VALUES, profileValues, updateBody, updateFormSchema } from './profile-values';

// add-employee-management task 10.2 — the Profile tab's values become the body of P1.EMP.04 (design D4 · D12):
// only the changed members and `expected_updated_at`, a cleared optional input is `null`, the rating is a number
// or `null`, and the API's schema judges the result.
const AUNG = employeeOf({ phone: '09 7700 0004', public_rating: 4 });
const STORED = profileValues(AUNG);
const T1 = AUNG.updated_at;

describe('the Profile tab values', () => {
  it('the rating choices are Not shown, then 1.0, 1.5 … 5.0', () => {
    expect(RATING_VALUES).toStrictEqual([
      '',
      '1.0',
      '1.5',
      '2.0',
      '2.5',
      '3.0',
      '3.5',
      '4.0',
      '4.5',
      '5.0',
    ]);
  });

  it('a stored employee fills the inputs: nulls are empty, the rating has one decimal', () => {
    expect(STORED).toStrictEqual({
      employee_code: 'E004',
      name_mm: 'ကိုအောင်',
      name_en: 'Ko Aung',
      phone: '09 7700 0004',
      join_date: '2026-09-01',
      internal_notes: '',
      public_profile: false,
      public_specialty_mm: '',
      public_specialty_en: '',
      public_rating: '4.0',
    });
  });

  it('Scenario: The admin edits — only the phone and expected_updated_at are sent', () => {
    expect(updateBody({ ...STORED, phone: '09 7800 0004' }, STORED, T1)).toStrictEqual({
      phone: '09 7800 0004',
      expected_updated_at: T1,
    });
  });

  it('Scenario: Ma Hnin rates — 4.5 is a number, Not shown is null, and nothing else is sent', () => {
    expect(updateBody({ ...STORED, public_rating: '4.5' }, STORED, T1)).toStrictEqual({
      public_rating: 4.5,
      expected_updated_at: T1,
    });
    expect(updateBody({ ...STORED, public_rating: '' }, STORED, T1)).toStrictEqual({
      public_rating: null,
      expected_updated_at: T1,
    });
  });

  it('a cleared optional input is null; the website switch and the specialty are sent when they change', () => {
    expect(
      updateBody(
        { ...STORED, phone: '  ', name_en: '', public_profile: true, public_specialty_en: 'Fades' },
        STORED,
        T1,
      ),
    ).toStrictEqual({
      phone: null,
      name_en: null,
      public_profile: true,
      public_specialty_en: 'Fades',
      expected_updated_at: T1,
    });
  });

  it('with nothing changed only expected_updated_at is sent', () => {
    expect(updateBody(STORED, STORED, T1)).toStrictEqual({ expected_updated_at: T1 });
  });

  it('the schema judges the body: a blank Myanmar name and a 201-character specialty are refused, a good edit parses', () => {
    const schema = updateFormSchema(STORED, T1);
    const issues = (values: unknown) => {
      const result = schema.safeParse(values);
      return result.success ? [] : result.error.issues.map((i) => [i.path.join('.'), i.code]);
    };
    expect(issues({ ...STORED, name_mm: ' ' })).toStrictEqual([['name_mm', 'too_small']]);
    expect(issues({ ...STORED, public_specialty_en: 'x'.repeat(201) })).toStrictEqual([
      ['public_specialty_en', 'too_big'],
    ]);
    expect(schema.parse({ ...STORED, phone: '09 7800 0004' })).toStrictEqual({
      phone: '09 7800 0004',
      expected_updated_at: T1,
    });
  });
});
