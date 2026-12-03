import { Suspense } from 'react';

import { ClockScreen } from './clock-screen';

// /me/clock — Me › Clock in/out (add-attendance-clock design D10): every signed-in employee, no code. The
// screen reads `?start=1` (the Today chip), so it renders inside a Suspense boundary (`useSearchParams`).
export default function ClockPage() {
  return (
    <Suspense>
      <ClockScreen />
    </Suspense>
  );
}
