import { ReceiptPage } from '../../receipt-page';

// `cacheComponents` is on for the whole app (add-public-website-pages design D6 · R1): the staff tree reads the cookie, the
// address or the session on every request and caches nothing, so this segment may block instead of prerendering a shell.
export const instant = false;

// /receipts/refund/[id] — the receipt of a refund (the change return of a FINISH) for any staff member in read scope (RL5).
export default async function ReceiptOfRefundPage({
  params,
}: {
  readonly params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <ReceiptPage kind="refund" id={id} />;
}
