'use client';

import { useLocale, useTranslations } from 'next-intl';

import type { Locale } from '@point/i18n';
import { type WarningDto, errorMessageKey, formatTime, localized } from '@point/shared';

import type { ScreenProblem } from '../pos/problem';
import { useMe } from '../session/use-me';
import { useAttendanceStatus } from './queries';

// "Each result has its own message" (add-attendance-clock spec · AD-ATT-01 · API Part 5 §16 · design D11):
// a refusal is its `error.<code>` text with the problem's `context`, a warning its
// `attendance.warning.<code>` text with its `params`. The branch of a message is named from the branches
// list — the branches of today's assignments (P5.ATT.01), then those in the caller's scope — never from the
// API's ids alone. A warning this screen does not know is not shown (nothing is invented).

type Translate = (key: string, values?: Record<string, string | number>) => string;

const numberOf = (value: unknown): number => (typeof value === 'number' ? value : 0);
const textOf = (value: unknown): string => (typeof value === 'string' ? value : '');

/** Shown in place of a branch name no list holds. */
const NO_NAME = '—';

export interface ClockMessages {
  readonly branchName: (id: string) => string;
  readonly problemText: (problem: ScreenProblem) => string;
  /** The text of each warning that has one, in the order the API sent them. */
  readonly warningTexts: (warnings: readonly WarningDto[]) => readonly string[];
  readonly time: (instant: string) => string;
}

export function useClockMessages(): ClockMessages {
  const t = useTranslations() as unknown as Translate;
  const locale = useLocale() as Locale;
  const me = useMe().data;
  const status = useAttendanceStatus().data;

  const branchName = (id: string): string => {
    const today = status?.branches.find((branch) => branch.id === id);
    if (today !== undefined) return localized(today, 'name', locale);
    const scoped = me?.branches_in_scope.find((branch) => branch.id === id);
    return scoped === undefined ? NO_NAME : localized(scoped, 'name', locale);
  };
  const time = (instant: string) => formatTime(instant, { locale });

  const problemText = ({ code, context }: ScreenProblem): string => {
    if (code === 'too_far') {
      return t(errorMessageKey(code), {
        distance: numberOf(context?.distance_meters),
        radius: numberOf(context?.radius_meters),
        branch: branchName(textOf(context?.branch_id)),
      });
    }
    return t(errorMessageKey(code));
  };

  const warningTexts = (warnings: readonly WarningDto[]): readonly string[] =>
    warnings.flatMap(({ code, params }) => {
      switch (code) {
        case 'late':
        case 'early_leave':
          return [t(`attendance.warning.${code}`, { minutes: numberOf(params?.minutes) })];
        case 'no_shift_today':
          return [t('attendance.warning.no_shift_today')];
        case 'previous_record_closed':
          if (textOf(params?.clock_out_at) === '') return [];
          return [
            t('attendance.warning.previous_record_closed', {
              branch: branchName(textOf(params?.branch_id)),
              time: time(textOf(params?.clock_out_at)),
            }),
          ];
        default:
          return [];
      }
    });

  return { branchName, problemText, warningTexts, time };
}
