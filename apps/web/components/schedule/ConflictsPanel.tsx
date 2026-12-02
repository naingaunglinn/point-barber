'use client';

import { useLocale, useTranslations } from 'next-intl';

import type { Locale } from '@point/i18n';
import { type Conflicts, type ScheduleConflict, formatDate, formatTime } from '@point/shared';
import { DataText, EmptyState, ErrorState, Skeleton } from '@point/ui';

import { screenProblem } from '../../lib/pos/problem';

// The "Conflicts to fix" panel (AD-SCH-02 · P2.SHF.07 · D-BKG-19 · design D6): the BOOKED bookings of the
// visible branch and week that no longer fit the roster, one entry per booking with its date, time, employee
// and a label for each reason (owner RS3). Bookings are only shown — they are moved or cancelled from the
// booking screens (#36 / #38), never from here.

const TO = ' – ';

interface Group {
  readonly booking_id: string;
  readonly employee_id: string;
  readonly starts_at: string;
  readonly ends_at: string;
  readonly reasons: ScheduleConflict['reason'][];
}

/** The items grouped by booking, in the order the API listed them. */
export function groupByBooking(items: readonly ScheduleConflict[]): Group[] {
  const groups = new Map<string, Group>();
  for (const item of items) {
    const group = groups.get(item.booking_id);
    if (group === undefined) {
      groups.set(item.booking_id, {
        booking_id: item.booking_id,
        employee_id: item.employee_id,
        starts_at: item.starts_at,
        ends_at: item.ends_at,
        reasons: [item.reason],
      });
    } else {
      group.reasons.push(item.reason);
    }
  }
  return [...groups.values()];
}

export function ConflictsPanel({
  data,
  error,
  onRetry,
  employeeName,
}: Readonly<{
  data: Conflicts | undefined;
  error: unknown;
  onRetry: () => void | Promise<unknown>;
  employeeName: (employeeId: string) => string;
}>) {
  const t = useTranslations('schedule.conflicts');
  const locale = useLocale() as Locale;
  let body;
  if (data === undefined && error !== null && error !== undefined) {
    const { code, request_id } = screenProblem(error);
    body = (
      <ErrorState
        problem={{ code, ...(request_id === '' ? {} : { request_id }) }}
        onRetry={onRetry}
      />
    );
  } else if (data === undefined) {
    body = <Skeleton shape="text" count={2} />;
  } else if (data.items.length === 0) {
    body = <EmptyState title={t('empty')} />;
  } else {
    body = (
      <ul className="grid gap-2" data-testid="conflicts-list">
        {groupByBooking(data.items).map((group) => (
          <li
            key={group.booking_id}
            className="grid gap-1 rounded-md border border-border p-3"
            data-testid={`conflict-${group.booking_id}`}
          >
            <p className="font-semibold">
              {formatDate(group.starts_at, { locale })} · {formatTime(group.starts_at, { locale })}
              {TO}
              {formatTime(group.ends_at, { locale })}
            </p>
            <p>
              <DataText>{employeeName(group.employee_id)}</DataText>
            </p>
            <ul className="flex flex-wrap gap-2">
              {group.reasons.map((reason) => (
                <li
                  key={reason}
                  className="rounded-full border border-border bg-muted px-2 py-0.5 text-xs font-semibold"
                  data-testid={`conflict-reason-${group.booking_id}-${reason}`}
                >
                  {t(`reason.${reason}`)}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    );
  }
  return (
    <section className="grid gap-3" aria-label={t('title')} data-testid="conflicts-panel">
      <h2 className="text-lg font-semibold">{t('title')}</h2>
      {body}
    </section>
  );
}
