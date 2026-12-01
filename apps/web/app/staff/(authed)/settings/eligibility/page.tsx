import { Suspense } from 'react';

import { EligibilityScreen } from './eligibility-screen';

// /settings/eligibility — Settings › Eligibility (add-service-eligibility design D6). The screen keeps
// the branch and the "From" date in the address (`?branch=&from=`), so it renders inside a Suspense
// boundary (Next.js `useSearchParams`).
export default function EligibilityPage() {
  return (
    <Suspense>
      <EligibilityScreen />
    </Suspense>
  );
}
