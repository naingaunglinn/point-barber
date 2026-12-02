import { Suspense } from 'react';

import { RosterScreen } from './roster-screen';

// /team/schedule — Team › Schedule, the roster (add-schedule-roster design D6). The screen keeps its branch,
// week and barber in the address, so it renders inside a Suspense boundary (`useSearchParams`).
export default function SchedulePage() {
  return (
    <Suspense>
      <RosterScreen />
    </Suspense>
  );
}
