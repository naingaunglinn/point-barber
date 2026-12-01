import { Suspense } from 'react';

import { ServicesScreen } from './services-screen';

// /settings/services — Settings › Services & categories (add-service-catalogue design D11). The screen
// reads its filters from the address, so it renders inside a Suspense boundary (Next.js `useSearchParams`).
export default function ServicesPage() {
  return (
    <Suspense>
      <ServicesScreen />
    </Suspense>
  );
}
