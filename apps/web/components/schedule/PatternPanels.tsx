'use client';

import { useTranslations } from 'next-intl';

import { type PatternSet, formatDate } from '@point/shared';
import { ErrorState, useFormat } from '@point/ui';

import { screenProblem } from '../../lib/pos/problem';
import { MainQueryState } from '../../lib/session/main-query-state';

// The two panels the weekly pattern shows around its editor, on *Team › Schedule › Weekly pattern* and on the
// employee page's Schedule tab (add-schedule-patterns design D9): the failed read with Retry, and the History
// list of every set with its dates.

export function PatternFailed({
  error,
  onRetry,
}: Readonly<{ error: unknown; onRetry: () => void | Promise<unknown> }>) {
  const { code, request_id } = screenProblem(error);
  return (
    <MainQueryState error={error}>
      <ErrorState
        problem={{ code, ...(request_id === '' ? {} : { request_id }) }}
        onRetry={onRetry}
      />
    </MainQueryState>
  );
}

/** Every set of the employee — past, current and scheduled — with its dates (the History switch). */
export function PatternHistory({ sets }: Readonly<{ sets: readonly PatternSet[] }>) {
  const t = useTranslations('schedule.pattern');
  const { locale } = useFormat('PatternHistory');
  return (
    <ul className="grid gap-1 rounded-md border border-border p-3" data-testid="pattern-history">
      {sets.map((set) => (
        <li key={set.effective_from} className="text-sm">
          {t('from')} {formatDate(set.effective_from ?? '', { locale })} · {t('until')}{' '}
          {set.effective_to === null ? t('untilOpen') : formatDate(set.effective_to, { locale })}
        </li>
      ))}
    </ul>
  );
}
