import { Suspense } from 'react';

import { TransfersScreen } from './transfers-screen';

// /stock/transfers — Transfers (add-stock-transfers design D11). The screen reads its filters from the address,
// so it renders inside a Suspense boundary (Next.js `useSearchParams`).
export default function StockTransfersPage() {
  return (
    <Suspense>
      <TransfersScreen />
    </Suspense>
  );
}
