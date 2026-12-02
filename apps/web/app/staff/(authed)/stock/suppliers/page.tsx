import { Suspense } from 'react';

import { SuppliersScreen } from './suppliers-screen';

// /stock/suppliers — Stock › Suppliers (add-product-catalogue design D11). The screen reads its filters and its
// drawer from the address, so it renders inside a Suspense boundary (Next.js `useSearchParams`).
export default function SuppliersPage() {
  return (
    <Suspense>
      <SuppliersScreen />
    </Suspense>
  );
}
