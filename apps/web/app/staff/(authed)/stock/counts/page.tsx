import { Suspense } from 'react';

import { CountsScreen } from './counts-screen';

// /stock/counts — Stock counts (add-stock-counts design D13). The screen reads its filters from the address, so it
// renders inside a Suspense boundary (Next.js `useSearchParams`).
export default function StockCountsPage() {
  return (
    <Suspense>
      <CountsScreen />
    </Suspense>
  );
}
