import { Suspense } from 'react';

import { BranchQrScreen } from './branch-qr-screen';

// /team/attendance/qr?branch=<code> — Team › Attendance › Branch QR (add-attendance-clock design D10). The
// screen keeps its branch in the address, so it renders inside a Suspense boundary (`useSearchParams`).
export default function BranchQrPage() {
  return (
    <Suspense>
      <BranchQrScreen />
    </Suspense>
  );
}
