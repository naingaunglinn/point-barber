'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { type BookingDto, type Problem } from '@point/shared';
import { FormAlert, ReasonDialog } from '@point/ui';

import { ApiProblem } from '../../lib/api/client';
import { useActiveCancelReasons, useCancelBooking } from '../../lib/booking/change.queries';

// *Cancel booking* (AD-BKG-05 · AD-RSN-01 · D-BKG-14 / 15 / 16 · add-booking-reschedule-cancel design D13 ·
// Recorded readings 1 / 8): the reasons of P3.CRS.01 as a radio group (the note appears for a reason that needs
// one), "{barber} will be notified." only when somebody else's barber is the one booked, "A cancelled booking
// can't be reactivated." always, the verb on the button and "Keep". A refusal (`reason_not_allowed`,
// `invalid_transition`, 403 …) stays in the dialog with the choice and the note kept.

type Refusal = Pick<Problem, 'code' | 'request_id'>;

export interface CancelBookingDialogProps {
  readonly booking: BookingDto;
  /** The signed-in user is the booked barber: the "will be notified" line is not shown. */
  readonly own: boolean;
  readonly onClose: () => void;
}

export function CancelBookingDialog({ booking, own, onClose }: CancelBookingDialogProps) {
  const t = useTranslations('booking.cancel');
  const reasons = useActiveCancelReasons(true);
  const cancel = useCancelBooking(booking.id);
  const [alert, setAlert] = useState<Refusal | null>(null);
  // The reasons did not load: the refusal of that read, in place of a list to choose from.
  const shown: Refusal | null =
    alert ??
    (reasons.isError
      ? reasons.error instanceof ApiProblem
        ? reasons.error.problem
        : { code: 'unknown', request_id: '' }
      : null);
  const consequence = [
    own ? null : t('willNotify', { barber: booking.booked_employee.display_name }),
    t('final'),
  ]
    .filter((line) => line !== null)
    .join(' ');
  return (
    <ReasonDialog
      open
      destructive
      title={t('title')}
      consequence={consequence}
      source={{ type: 'master', options: reasons.data ?? [] }}
      noteMaxLength={1000}
      confirmLabel={t('title')}
      keepLabel={t('keep')}
      confirmDisabled={() => reasons.data === undefined}
      alert={
        shown === null ? undefined : (
          <FormAlert problem={shown} data-testid="booking-cancel-alert" />
        )
      }
      onCancel={onClose}
      onConfirm={async ({ reason_id, note }) => {
        setAlert(null);
        if (reason_id === undefined) return;
        try {
          await cancel.mutateAsync({
            reason_id,
            ...(note === null || note === undefined ? {} : { note }),
          });
          onClose();
        } catch (error) {
          setAlert(
            error instanceof ApiProblem ? error.problem : { code: 'unknown', request_id: '' },
          );
        }
      }}
    />
  );
}
