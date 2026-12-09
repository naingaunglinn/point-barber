import { Suspense } from 'react';

import { CalendarScreen } from './calendar-screen';

// /calendar — the Day view of the Calendar group (add-booking-calendar design D7 · AD-NAV-02). The screen keeps
// its branch and date in the address, so it renders inside a Suspense boundary (`useSearchParams`).
export default function CalendarPage() {
  return (
    <Suspense>
      <CalendarScreen />
    </Suspense>
  );
}
