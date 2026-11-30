import { describe, expect, it } from 'vitest';

import { emptyWeek, weekOf } from '../../test/website-fixtures';
import { HOUR_TIMES, hoursBody, hoursFormSchema, hoursValues, timeOptions } from './hours-values';

// add-website-management task 7.4 — spec "An hours save is a whole valid week" (P8.WEB.04 · P8-RULE-12 ·
// owner WM3 ★): the grid's values, the body they become and the field codes the API's own schema gives.

const STAMP = '2026-10-01T09:00:00.000+06:30';

describe('the hours grid values', () => {
  it('Scenario: A configured week — seven days Monday first, times as HH:mm', () => {
    const { days } = hoursValues(weekOf());
    expect(days.map((day) => day.day_of_week)).toStrictEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(days[0]).toStrictEqual({
      day_of_week: 1,
      is_closed: false,
      opens_at: '09:00',
      closes_at: '21:00',
    });
  });

  it('Scenario: A branch without rows — every day closed, no invented hours', () => {
    const { days } = hoursValues(emptyWeek());
    expect(days).toHaveLength(7);
    expect(days.every((day) => day.is_closed && day.opens_at === '' && day.closes_at === '')).toBe(
      true,
    );
  });

  it('a closed day sends no times and the week sends the updated_at it loaded', () => {
    const values = hoursValues(weekOf());
    values.days[0] = { day_of_week: 1, is_closed: true, opens_at: '09:00', closes_at: '21:00' };
    const body = hoursBody(values, STAMP) as { days: unknown[]; expected_updated_at: string };
    expect(body.days[0]).toStrictEqual({
      day_of_week: 1,
      is_closed: true,
      opens_at: null,
      closes_at: null,
    });
    expect(body.days[1]).toStrictEqual({
      day_of_week: 2,
      is_closed: false,
      opens_at: '09:00',
      closes_at: '21:00',
    });
    expect(body.expected_updated_at).toBe(STAMP);
  });
});

describe('the hours grid schema — the API checks, in the API order', () => {
  const issues = (patch: (days: ReturnType<typeof hoursValues>['days']) => void) => {
    const values = hoursValues(weekOf());
    patch(values.days);
    const result = hoursFormSchema(STAMP).safeParse(values);
    return result.success
      ? []
      : result.error.issues.map((issue) => [issue.path.join('.'), issue.message]);
  };

  it('Scenario: A valid week passes', () => {
    expect(issues(() => undefined)).toStrictEqual([]);
  });

  it.each([
    ['09:00', '00:00', 'overnight_not_allowed'],
    ['21:00', '09:00', 'closes_before_opens'],
    ['09:00', '09:00', 'closes_before_opens'],
  ])('Scenario: open %s – %s → %s on that day', (opens, closes, code) => {
    expect(
      issues((days) => {
        days[2] = { day_of_week: 3, is_closed: false, opens_at: opens, closes_at: closes };
      }),
    ).toStrictEqual([['days.2', expect.stringContaining(code)]]);
  });

  it('Scenario: 09:00 – 09:01 is accepted', () => {
    expect(
      issues((days) => {
        days[0] = { day_of_week: 1, is_closed: false, opens_at: '09:00', closes_at: '09:01' };
      }),
    ).toStrictEqual([]);
  });

  it('Scenario: an open day without a time asks for both', () => {
    expect(
      issues((days) => {
        days[4] = { day_of_week: 5, is_closed: false, opens_at: '', closes_at: '21:00' };
      }),
    ).toStrictEqual([['days.4', expect.stringContaining('times_required')]]);
  });
});

describe('the time pickers', () => {
  it('offer every 15 minutes of the day', () => {
    expect(HOUR_TIMES).toHaveLength(96);
    expect(timeOptions('')[36]).toStrictEqual({ value: '09:00', label: '9:00 AM' });
  });

  it('keep a stored time that is not on the grid (09:01 saved by the API)', () => {
    const options = timeOptions('09:01');
    expect(options).toHaveLength(97);
    expect(options.find((option) => option.value === '09:01')?.label).toBe('9:01 AM');
    expect(options.map((option) => option.value)).toStrictEqual(
      [...options.map((option) => option.value)].sort(),
    );
  });
});
