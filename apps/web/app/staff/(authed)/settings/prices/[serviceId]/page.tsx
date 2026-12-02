import { PricePageScreen } from './price-page-screen';

// /settings/prices/[serviceId] — the price page of one service, the same page as the Prices tab of the
// service form (add-service-prices design D9 · owner SP7 · AD-CMP-08).
export default async function PricePage({
  params,
}: {
  readonly params: Promise<{ serviceId: string }>;
}) {
  const { serviceId } = await params;
  return <PricePageScreen serviceId={serviceId} />;
}
