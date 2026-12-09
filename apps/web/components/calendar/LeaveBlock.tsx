'use client';

import { useTranslations } from 'next-intl';

import { FlagChip } from '@point/ui';

// A leave block of the roster read (AD-CAL-01 · D-LV-04 · D-LV-05 · AD-CMP-06): the type name in the language of
// the screen — `calendar.leave.generic` when the type is not in the list — and, for a PENDING leave, the
// `pending_leave` flag. An APPROVED leave carries no flag. Hatched, never interactive.

export function LeaveBlock({
  label,
  pending,
}: Readonly<{ label: string | null; pending: boolean }>) {
  const t = useTranslations('calendar');
  return (
    <div
      data-testid="leave-block"
      className="flex h-full flex-col gap-1 overflow-hidden rounded-sm border border-border bg-hatch p-1 text-xs"
    >
      <span className="w-fit rounded-sm bg-card px-1 font-semibold">
        {label ?? t('leave.generic')}
      </span>
      {pending ? <FlagChip flag="pending_leave" /> : null}
    </div>
  );
}
