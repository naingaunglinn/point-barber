import { z } from 'zod';

import {
  type BranchHoursWeek,
  type BranchHoursWriteBody,
  WebsiteLimits,
  branchHoursWriteSchema,
  formatTime,
} from '@point/shared';

// The hours grid's values and the body they become (P8.WEB.04 · P8-RULE-12 · owner WM3 ★ · AD-FORM-01 /
// 03 / 04 · add-website-management design D5 / D15 · task 7.4). Every time is the text `HH:mm` or empty;
// the body is checked by the API's own schema, so the grid shows the field codes the API would send
// (`times_not_allowed`, `times_required`, `overnight_not_allowed`, `closes_before_opens`) under the day
// at `days.<i>`.

export interface HoursDayValues {
  day_of_week: number;
  is_closed: boolean;
  /** `HH:mm`, or '' while none is chosen. */
  opens_at: string;
  closes_at: string;
}

export interface HoursFormValues {
  days: HoursDayValues[];
}

/** A branch with no hour rows starts with every day closed and no times (departure: no invented hours). */
export function hoursValues(week: BranchHoursWeek): HoursFormValues {
  const stored = new Map(week.days.map((day) => [day.day_of_week, day]));
  const days = Array.from({ length: WebsiteLimits.WEEK_DAYS }, (_, index): HoursDayValues => {
    const dayOfWeek = index + 1;
    const day = stored.get(dayOfWeek);
    return day === undefined
      ? { day_of_week: dayOfWeek, is_closed: true, opens_at: '', closes_at: '' }
      : {
          day_of_week: dayOfWeek,
          is_closed: day.is_closed,
          opens_at: day.opens_at ?? '',
          closes_at: day.closes_at ?? '',
        };
  });
  return { days };
}

/** The body of P8.WEB.04: a closed day sends no times; `expected_updated_at` is the week as loaded. */
export function hoursBody(values: HoursFormValues, expectedUpdatedAt: string | null): unknown {
  return {
    days: values.days.map((day) => ({
      day_of_week: day.day_of_week,
      is_closed: day.is_closed,
      opens_at: day.is_closed || day.opens_at === '' ? null : day.opens_at,
      closes_at: day.is_closed || day.closes_at === '' ? null : day.closes_at,
    })),
    expected_updated_at: expectedUpdatedAt,
  };
}

/** The form's schema for one loaded week: the inputs → the body → `branchHoursWriteSchema`. */
export function hoursFormSchema(
  expectedUpdatedAt: string | null,
): z.ZodType<BranchHoursWriteBody, HoursFormValues> {
  return z
    .custom<HoursFormValues>()
    .transform((values): unknown => hoursBody(values, expectedUpdatedAt))
    .pipe(branchHoursWriteSchema);
}

const STEP_MINUTES = 15;

const timeText = (minutes: number): string =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/** The times the pickers offer: every 15 minutes of the day, `HH:mm`, in order. */
export const HOUR_TIMES: readonly string[] = Array.from(
  { length: (24 * 60) / STEP_MINUTES },
  (_, index) => timeText(index * STEP_MINUTES),
);

const GRID_OPTIONS = HOUR_TIMES.map((time) => ({
  value: time,
  label: formatTime(time, { locale: 'en' }),
}));

/**
 * The options of a picker whose value is `value`: the 15-minute times, plus the stored time itself when it
 * is not on that grid (09:01 saved by the API stays visible and selectable).
 */
export function timeOptions(value: string): readonly { value: string; label: string }[] {
  if (value === '' || HOUR_TIMES.includes(value)) return GRID_OPTIONS;
  return [...GRID_OPTIONS, { value, label: formatTime(value, { locale: 'en' }) }].sort((a, b) =>
    a.value < b.value ? -1 : 1,
  );
}
