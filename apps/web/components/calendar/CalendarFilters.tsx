'use client';

import { X } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { BookingStatus } from '@point/shared';
import { Button, DataText, MultiSelect } from '@point/ui';

import { DEFAULT_STATUSES } from '../../lib/calendar/url-state';

// The barber and status filters of the calendar (add-booking-calendar-views design D5 · AD-CAL-06 · AD-LIST-01 ·
// D-BKG-18): a multi-select of barbers (none chosen = every barber) and one of statuses (Booked, Started and
// Completed unless the user adds Cancelled; at least one stays chosen). What differs from the default shows as a
// removable chip, and "Clear all" puts everything back. The choice lives in the address — the screen owns it.

const STATUS_NAMES = { 0: 'CANCELLED', 1: 'BOOKED', 2: 'STARTED', 3: 'COMPLETED' } as const;
const STATUS_ORDER: readonly BookingStatus[] = [
  BookingStatus.BOOKED,
  BookingStatus.STARTED,
  BookingStatus.COMPLETED,
  BookingStatus.CANCELLED,
];

export function CalendarFilters({
  barbers,
  barberOptions,
  statuses,
  onBarbers,
  onStatuses,
}: Readonly<{
  barbers: readonly string[];
  /** The barbers of the view in `employee_code` order; null hides the barber filter (a one-employee view). */
  barberOptions: readonly { readonly id: string; readonly name: string }[] | null;
  statuses: readonly BookingStatus[];
  onBarbers: (ids: readonly string[]) => void;
  onStatuses: (statuses: readonly BookingStatus[]) => void;
}>) {
  const t = useTranslations('calendar.filter');
  const tStatus = useTranslations('status.bookings');
  const tCommon = useTranslations('common');
  const statusLabel = (code: BookingStatus) => tStatus(STATUS_NAMES[code]);
  const isDefault =
    statuses.length === DEFAULT_STATUSES.length &&
    DEFAULT_STATUSES.every((code) => statuses.includes(code));
  const chips = [
    ...barbers.map((id) => ({
      key: `barber-${id}`,
      label: barberOptions?.find((option) => option.id === id)?.name ?? id,
      remove: () => onBarbers(barbers.filter((other) => other !== id)),
    })),
    ...(isDefault
      ? []
      : statuses.map((code) => ({
          key: `status-${code}`,
          label: statusLabel(code),
          remove: () => {
            if (statuses.length > 1) onStatuses(statuses.filter((other) => other !== code));
          },
        }))),
  ];
  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="calendar-filters">
      {barberOptions === null ? null : (
        <MultiSelect
          label={t('barbers')}
          options={barberOptions.map((option) => ({
            value: option.id,
            label: option.name,
            testId: `barber-${option.id}`,
          }))}
          values={barbers}
          onChange={onBarbers}
          data-testid="filter-barbers"
        />
      )}
      <MultiSelect
        label={t('status')}
        min={1}
        options={STATUS_ORDER.map((code) => ({
          value: String(code),
          label: statusLabel(code),
          testId: `status-${code}`,
        }))}
        values={statuses.map(String)}
        onChange={(values) =>
          onStatuses(STATUS_ORDER.filter((code) => values.includes(String(code))))
        }
        data-testid="filter-status"
      />
      {chips.map((chip) => (
        <Button
          key={chip.key}
          variant="secondary"
          icon={<X aria-hidden />}
          onClick={chip.remove}
          data-testid="filter-chip"
          data-filter={chip.key}
        >
          <span className="sr-only">{tCommon('upload.remove')} </span>
          <DataText>{chip.label}</DataText>
        </Button>
      ))}
      {chips.length === 0 ? null : (
        <Button
          variant="ghost"
          onClick={() => {
            onBarbers([]);
            onStatuses(DEFAULT_STATUSES);
          }}
          data-testid="filter-clear"
        >
          {tCommon('action.clearAll')}
        </Button>
      )}
    </div>
  );
}
