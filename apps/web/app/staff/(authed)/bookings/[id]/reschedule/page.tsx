import { RescheduleScreen } from './reschedule-screen';

// /bookings/[id]/reschedule — move a BOOKED booking (AD-BKG-04 · add-booking-reschedule-cancel design D13).
export default async function ReschedulePage({
  params,
}: {
  readonly params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <RescheduleScreen id={id} />;
}
