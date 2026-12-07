import { CountScreen } from './count-screen';

// /stock/counts/[id] — one count (add-stock-counts design D13); the link of the `stock.count_posted` notification.
export default async function StockCountPage({
  params,
}: Readonly<{ params: Promise<{ id: string }> }>) {
  const { id } = await params;
  return <CountScreen id={id} />;
}
