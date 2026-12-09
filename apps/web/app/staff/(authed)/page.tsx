import { Suspense } from 'react';

import { StartRedirect } from './start-redirect';

// The start page of the staff app (add-dashboards owner DS1 ★ · AD-NAV-01): Home for a holder of a tile code, Today for
// everyone else — see `StartRedirect`. It replaces the fixed redirect to Today of add-walkin-visit-checkout task 10.1.
export default function StartPage() {
  return (
    <Suspense>
      <StartRedirect />
    </Suspense>
  );
}
