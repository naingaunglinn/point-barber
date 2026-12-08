'use client';

import type { AvailabilityDates, AvailabilitySlots, Instant } from '@point/shared';
import { FormField, type FieldError, TimeSlotPicker } from '@point/ui';
import { useTranslations } from 'next-intl';

import { DateStrip } from './DateStrip';

// The date and time section (AD-BKG-01 6 · P2.AVL.01 / 02 · P2-RULE-10 · AD-CAL-05 · add-staff-booking task
// 7.5): only the start times the availability function offers for the chosen barber, items and place — the
// same function the website and the reschedule use — at its slot interval. Until a barber and a service are
// chosen it says what is missing instead.

export interface DateTimeSectionProps {
  /** A barber and at least one service are chosen: the function can be asked. */
  readonly ready: boolean;
  readonly dates: AvailabilityDates | undefined;
  readonly slots: AvailabilitySlots | undefined;
  readonly date: string;
  readonly onDate: (date: string) => void;
  readonly startsAt: string;
  readonly onStart: (startsAt: Instant) => void;
  readonly error?: FieldError | undefined;
}

export function DateTimeSection({
  ready,
  dates,
  slots,
  date,
  onDate,
  startsAt,
  onStart,
  error,
}: DateTimeSectionProps) {
  const t = useTranslations('booking.drawer.date');
  return (
    <section className="grid gap-3" data-testid="booking-section-date">
      <h3 className="text-sm font-semibold">{t('label')}</h3>
      {!ready ? (
        <p className="text-sm text-muted-foreground" data-testid="booking-date-wait">
          {t('wait')}
        </p>
      ) : (
        <>
          <DateStrip dates={dates?.dates} value={date} onChange={onDate} />
          <FormField label={t('time')} required error={error}>
            {() => (
              <TimeSlotPicker
                aria-label={t('time')}
                loading={slots === undefined}
                slots={slots?.slots ?? []}
                value={startsAt === '' ? null : (startsAt as Instant)}
                onChange={onStart}
              />
            )}
          </FormField>
        </>
      )}
    </section>
  );
}
