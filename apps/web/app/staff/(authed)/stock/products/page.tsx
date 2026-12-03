import { Suspense } from 'react';

import { ProductsScreen } from './products-screen';

// /stock/products — Stock › Products and its category panel (add-product-catalogue design D11). The screen
// reads its filters from the address, so it renders inside a Suspense boundary (Next.js `useSearchParams`).
export default function ProductsPage() {
  return (
    <Suspense>
      <ProductsScreen />
    </Suspense>
  );
}
