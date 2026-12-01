import { ReceiptPage } from '../../receipt-page';

// /receipts/sale/[id] — the receipt of a FINISHED sale for any staff member in read scope (add-receipts-list-lookup RL5).
export default async function ReceiptOfSalePage({
  params,
}: {
  readonly params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <ReceiptPage kind="sale" id={id} />;
}
