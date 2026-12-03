import { Suspense } from 'react';

import { PurchasesScreen } from './purchases-screen';

// /stock/purchases — Purchases (add-purchases design D11). The screen reads its filters from the address, so it
// renders inside a Suspense boundary (Next.js `useSearchParams`).
export default function PurchasesPage() {
  return (
    <Suspense>
      <PurchasesScreen />
    </Suspense>
  );
}
