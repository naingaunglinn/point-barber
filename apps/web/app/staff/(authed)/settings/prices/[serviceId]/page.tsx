import { Suspense } from 'react';

import { PricePageScreen } from './price-page-screen';

// /settings/prices/[serviceId] — the price page of one service, the same page as the Prices tab of the
// service form (add-service-prices design D9 · owner SP7 · AD-CMP-08). The branch comes from the address, so
// the screen renders inside a Suspense boundary (Next.js `useSearchParams`).
export default async function PricePage({
  params,
}: {
  readonly params: Promise<{ serviceId: string }>;
}) {
  const { serviceId } = await params;
  return (
    <Suspense>
      <PricePageScreen serviceId={serviceId} />
    </Suspense>
  );
}
