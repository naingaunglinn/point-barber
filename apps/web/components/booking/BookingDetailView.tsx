'use client';

import { ErrorState, Skeleton } from '@point/ui';

import { useBooking } from '../../lib/booking/read.queries';
import { screenProblem } from '../../lib/pos/problem';
import { MainQueryState } from '../../lib/session/main-query-state';
import { BookingDetail } from './BookingDetail';

// One booking read and shown (AD-STATE-01 … 04 · AD-BKG-03): the skeleton while it loads, the error state with
// Retry when the first load failed, the 403 / 404 page when the booking is refused or unknown (the same answer
// for both — P3-RULE-11), else the detail. A failed read in the background keeps the booking shown. Used by the
// page `/bookings/<id>` and by the drawer `?drawer=booking:<id>`.

export function BookingDetailView({ id }: Readonly<{ id: string }>) {
  const booking = useBooking(id);
  if (booking.data !== undefined) {
    return <BookingDetail booking={booking.data} onReload={() => booking.refetch()} />;
  }
  if (booking.isError) {
    const { code, request_id } = screenProblem(booking.error);
    return (
      <MainQueryState error={booking.error}>
        <ErrorState
          problem={{ code, ...(request_id === '' ? {} : { request_id }) }}
          onRetry={() => booking.refetch()}
        />
      </MainQueryState>
    );
  }
  return <Skeleton shape="text" count={5} />;
}
