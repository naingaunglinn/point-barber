import { Suspense } from 'react';

import { StockLevelsScreen } from './levels-screen';

// /stock/levels — Stock levels (add-stock-levels-usage design D14). The screen reads its filters from the
// address, so it renders inside a Suspense boundary (Next.js `useSearchParams`).
export default function StockLevelsPage() {
  return (
    <Suspense>
      <StockLevelsScreen />
    </Suspense>
  );
}
