import { TransferScreen } from './transfer-screen';

// /stock/transfers/[id] — one transfer: the draft form, the lock banner or the receive form (add-stock-transfers
// design D11). Reachable without a transfer code by the receiver (the Today card, the notification link).
export default async function TransferPage({
  params,
}: {
  readonly params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <TransferScreen id={id} />;
}
