import { BookingScreen } from './booking-screen';

// /bookings/[id] — one booking (AD-NAV-06 · AD-BKG-03 · add-staff-booking design D12): the notification link of
// Part 3 §8 and the page a saved booking opens.
export default async function BookingPage({
  params,
}: {
  readonly params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <BookingScreen id={id} />;
}
