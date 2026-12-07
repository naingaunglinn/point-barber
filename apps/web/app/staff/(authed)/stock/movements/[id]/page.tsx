import { Suspense } from 'react';

import { MovementsScreen } from '../movements-screen';

// /stock/movements/<id> — the target of the `stock.adjusted` notification (design D14): the list with that
// movement's drawer open.
export default async function StockMovementPage({
  params,
}: {
  readonly params: Promise<{ readonly id: string }>;
}) {
  const { id } = await params;
  return (
    <Suspense>
      <MovementsScreen openId={id} />
    </Suspense>
  );
}
