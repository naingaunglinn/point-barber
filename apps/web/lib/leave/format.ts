'use client';

import { useLocale, useTranslations } from 'next-intl';

import type { Locale } from '@point/i18n';
import {
  DayPortion,
  type Leave,
  type MeResponse,
  formatDate,
  formatTime,
  localized,
} from '@point/shared';

import { useMe } from '../session/use-me';

// How a leave is written on the screens (AD-FMT-02 · AD-FMT-03 · AD-L10N-03 · add-leave-requests design
// D10 · D11): `05/Oct/2026`, a range as `05/Oct/2026 – 07/Oct/2026`, a half day with the company's cut-off
// as a 12-hour time ("Morning (until 1:00 PM)"). The cut-off is `leave.half_day_cutoff_time`, a
// client-readable company setting that `/me` carries (design D10 names `GET /v1/settings/effective`; the
// same value, no second request); 13:00 until `/me` is loaded (D-LV-05).

export const DEFAULT_CUTOFF = '13:00';
/** Between two dates of a range. */
const TO = ' – ';

export function cutoffOf(me: MeResponse | undefined): string {
  const value = me?.settings['leave.half_day_cutoff_time'];
  return typeof value === 'string' && /^\d{2}:\d{2}$/.test(value) ? value : DEFAULT_CUTOFF;
}

export function useLeaveText() {
  const t = useTranslations('leave');
  const locale = useLocale() as Locale;
  const me = useMe().data;
  const cutoff = formatTime(cutoffOf(me), { locale });
  return {
    locale,
    /** The dates of a leave: one date, or the range. */
    dates: (leave: Pick<Leave, 'start_date' | 'end_date'>): string =>
      leave.start_date === leave.end_date
        ? formatDate(leave.start_date, { locale })
        : [leave.start_date, leave.end_date].map((day) => formatDate(day, { locale })).join(TO),
    /** The day portion as the form and the lists name it. */
    portion: (portion: number): string =>
      portion === DayPortion.MORNING
        ? t('portion.morningUntil', { time: cutoff })
        : portion === DayPortion.AFTERNOON
          ? t('portion.afternoonFrom', { time: cutoff })
          : t('portion.full'),
    /** The leave's type and employee in the UI language (the names the API shipped — LR6). */
    typeName: (leave: Pick<Leave, 'leave_type'>): string =>
      localized(leave.leave_type, 'name', locale),
    employeeName: (leave: Pick<Leave, 'employee'>): string =>
      localized(leave.employee, 'name', locale),
  };
}
