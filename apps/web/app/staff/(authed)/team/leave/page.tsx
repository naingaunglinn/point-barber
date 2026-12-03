import { Suspense } from 'react';

import { TeamLeaveScreen } from './team-leave-screen';

// /team/leave — Team › Leave (add-leave-requests design D10). The screen keeps its filters and its drawer in
// the address, so it renders inside a Suspense boundary (`useSearchParams`).
export default function TeamLeavePage() {
  return (
    <Suspense>
      <TeamLeaveScreen />
    </Suspense>
  );
}
