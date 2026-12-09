'use client';

import { CircleCheck, CircleDot, CircleX, Clock, ClockAlert, LogOut, UserX } from 'lucide-react';
import { useTranslations } from 'next-intl';

import type { TodayAttendanceItem } from '@point/shared';

// The "who is in" state of one employee (P5.ATR.09 — AR2 ★ · AD-ATT-03 · AD-A11Y-03): an icon and the text
// together, from `attendance.state.*`. AD-CMP-05 lists no tone for these seven states, so each takes the tone
// of the status map's nearest meaning (late and absent are the danger of their flags, in is success, left is
// muted, on leave is info, not yet is neutral) — recorded in the pull request, not a new status-map entry.

type State = TodayAttendanceItem['state'];

const STYLE: Readonly<Record<State, { readonly icon: typeof Clock; readonly tone: string }>> = {
  clocked_in: { icon: CircleCheck, tone: 'border-transparent bg-success-subtle text-success' },
  unscheduled_in: { icon: CircleDot, tone: 'border-transparent bg-warning-subtle text-warning' },
  clocked_out: { icon: LogOut, tone: 'border-border text-muted-foreground' },
  on_leave: { icon: CircleX, tone: 'border-transparent bg-info-subtle text-info' },
  late: { icon: ClockAlert, tone: 'border-destructive text-destructive' },
  absent: { icon: UserX, tone: 'border-destructive text-destructive' },
  not_yet: { icon: Clock, tone: 'border-border text-foreground' },
};

export function TodayStateBadge({ state }: Readonly<{ state: State }>) {
  const t = useTranslations('attendance.state');
  const { icon: Icon, tone } = STYLE[state];
  return (
    <span
      data-slot="today-state"
      data-state={state}
      className={`inline-flex max-w-full items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-semibold ${tone}`}
    >
      <Icon aria-hidden className="size-3.5 shrink-0" />
      {t(state)}
    </span>
  );
}
