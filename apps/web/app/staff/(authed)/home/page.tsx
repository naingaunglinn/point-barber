import { Suspense } from 'react';

import { HomeScreen } from './home-screen';

// /home — Home, the first item of the rail (add-dashboards design D6 · AD-NAV-03). The branch comes from the address
// (`?branch=<code>`), so the screen renders inside a Suspense boundary.
export default function HomePage() {
  return (
    <Suspense>
      <HomeScreen />
    </Suspense>
  );
}
