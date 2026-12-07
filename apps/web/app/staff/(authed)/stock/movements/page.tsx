import { Suspense } from 'react';

import { MovementsScreen } from './movements-screen';

// /stock/movements — Movements (add-stock-levels-usage design D14). The screen reads its filters from the
// address, so it renders inside a Suspense boundary (Next.js `useSearchParams`).
export default function StockMovementsPage() {
  return (
    <Suspense>
      <MovementsScreen />
    </Suspense>
  );
}
