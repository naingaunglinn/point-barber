'use client';

import { type Instant, formatTime } from '@point/shared';
import { Button, FormAlert, useFormat } from '@point/ui';
import { useTranslations } from 'next-intl';

// The 409 `slot_taken` of a create (AD-CAL-05 · D-BKG-08 · P3-RULE-04 · add-staff-booking task 7.6): "This time
// was just taken" at the top, the nearest free times of the same barber as buttons — one tap sets the time,
// with no new lookup — and "Pick another barber", which scrolls to the barber section. Every choice is kept.

export interface SlotTakenAlertProps {
  readonly nextFree: readonly string[];
  readonly onPick: (startsAt: Instant) => void;
  readonly onPickBarber: () => void;
}

export function SlotTakenAlert({ nextFree, onPick, onPickBarber }: SlotTakenAlertProps) {
  const t = useTranslations('booking.drawer.slot');
  const format = useFormat('SlotTakenAlert');
  return (
    <div className="grid gap-2" data-testid="booking-slot-taken">
      <FormAlert problem={{ code: 'slot_taken', request_id: '' }} />
      <div className="flex flex-wrap gap-2">
        {nextFree.map((startsAt) => (
          <Button
            key={startsAt}

            onClick={() => onPick(startsAt as Instant)}
            data-testid={`booking-next-free-${startsAt}`}
          >
            {formatTime(startsAt, format)}
          </Button>
        ))}
        <Button variant="ghost" onClick={onPickBarber} data-testid="booking-pick-barber">
          {t('pickAnotherBarber')}
        </Button>
      </div>
    </div>
  );
}
