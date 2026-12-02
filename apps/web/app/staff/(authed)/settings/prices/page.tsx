import { Suspense } from 'react';

import { PricesScreen } from './prices-screen';

// /settings/prices — Settings › Prices (add-service-prices design D9 · owner SP7). The screen reads its branch
// from the address, so it renders inside a Suspense boundary (Next.js `useSearchParams`).
export default function PricesPage() {
  return (
    <Suspense>
      <PricesScreen />
    </Suspense>
  );
}
