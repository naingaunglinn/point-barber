import { ProductScreen } from './product-screen';

// /stock/products/[id] — a product: the form, the stock by branch and Archive / Restore (design D11b).
export default async function ProductPage({
  params,
}: {
  readonly params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <ProductScreen id={id} />;
}
