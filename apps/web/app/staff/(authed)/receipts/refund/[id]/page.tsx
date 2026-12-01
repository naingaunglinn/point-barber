import { ReceiptPage } from '../../receipt-page';

// /receipts/refund/[id] — the receipt of a refund (the change return of a FINISH) for any staff member in read scope (RL5).
export default async function ReceiptOfRefundPage({
  params,
}: {
  readonly params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <ReceiptPage kind="refund" id={id} />;
}
