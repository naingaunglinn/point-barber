import { ReceiptPage } from '../../receipt-page';

// `cacheComponents` is on for the whole app (add-public-website-pages design D6 · R1): the staff tree reads the cookie, the
// address or the session on every request and caches nothing, so this segment may block instead of prerendering a shell.
export const instant = false;

// /receipts/sale/[id] — the receipt of a FINISHED sale for any staff member in read scope (add-receipts-list-lookup RL5).
export default async function ReceiptOfSalePage({
  params,
}: {
  readonly params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <ReceiptPage kind="sale" id={id} />;
}
