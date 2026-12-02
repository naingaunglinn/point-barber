'use client';

import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';

import { localized } from '@point/shared';
import { PageHeader, useFormat } from '@point/ui';

import { PricesPanel } from '../../../../../../components/prices/PricesPanel';
import { usePriceAccess } from '../../../../../../lib/prices/access';
import { useServiceDetail } from '../../../../../../lib/prices/queries';
import { RefusedPage } from '../../../../../../lib/session/main-query-state';

// /settings/prices/[serviceId] — the full-page price of one service (add-service-prices task 8.2 · spec "The
// price page opens from the service form and from Settings › Prices" · AD-STATE-04 · AD-LAY-06): the same
// panel as the Prices tab of the service form. Without a price code the page is the 403 page, decided before
// any request.
export function PricePageScreen({ serviceId }: Readonly<{ serviceId: string }>) {
  const access = usePriceAccess();
  return access.any ? <PricePage serviceId={serviceId} /> : <RefusedPage code="forbidden" />;
}

function PricePage({ serviceId }: Readonly<{ serviceId: string }>) {
  const t = useTranslations('prices');
  const { locale } = useFormat('PricePageScreen');
  const service = useServiceDetail(serviceId);
  const branch = useSearchParams().get('branch') ?? undefined;
  const name = service.data === undefined ? t('title') : localized(service.data, 'name', locale);
  return (
    <div className="grid w-full min-w-0 gap-6" data-testid="price-page">
      <title>{name}</title>
      <PageHeader title={name} />
      <PricesPanel serviceId={serviceId} initialBranchId={branch} />
    </div>
  );
}
