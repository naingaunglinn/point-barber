import { Suspense } from 'react';

import { TeamAttendanceScreen } from './team-attendance-screen';

// /team/attendance?view=today|records — Team › Attendance (add-attendance-records design D10). The screen keeps
// its view, filters and drawer in the address, so it renders inside a Suspense boundary (`useSearchParams`).
export default function TeamAttendancePage() {
  return (
    <Suspense>
      <TeamAttendanceScreen />
    </Suspense>
  );
}
