import { Suspense } from 'react';

import { PatternScreen } from './pattern-screen';

// /team/schedule/pattern — Team › Schedule › Weekly pattern (add-schedule-patterns design D9). The screen keeps
// its branch and employee in the address, so it renders inside a Suspense boundary (`useSearchParams`).
export default function PatternPage() {
  return (
    <Suspense>
      <PatternScreen />
    </Suspense>
  );
}
