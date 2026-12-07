import { PurchaseScreen } from './purchase-screen';

// /stock/purchases/[id] — one purchase (add-purchases design D11).
export default async function PurchasePage({
  params,
}: {
  readonly params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <PurchaseScreen id={id} />;
}
