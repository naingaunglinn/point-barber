'use client';

import { PricesPanel } from '../../../../../../../components/prices/PricesPanel';
import { usePriceAccess } from '../../../../../../../lib/prices/access';
import { useServicePage } from '../../../../../../../lib/services/service-context';
import { RefusedPage } from '../../../../../../../lib/session/main-query-state';

// /settings/services/[id]/prices — the Prices tab (add-service-prices task 8.2 · spec "The price page opens from
// the service form and from Settings › Prices" · AD-SVC-02 · AD-STATE-04 · owner SP7): the same `PricesPanel` as
// the full page `/settings/prices/<id>`. A caller without a price code who types the address gets the 403 page,
// decided before any price request.
export function PricesTab() {
  const { service } = useServicePage();
  const access = usePriceAccess();
  return access.any ? <PricesPanel serviceId={service.id} /> : <RefusedPage code="forbidden" />;
}
