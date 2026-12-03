import { SaleScreen } from './sale-screen';

// `cacheComponents` is on for the whole app (add-public-website-pages design D6 · R1): the staff tree reads the cookie, the
// address or the session on every request and caches nothing, so this segment may block instead of prerendering a shell.
export const instant = false;

// /sales/[id] — a sale by its link (AD-NAV-06), whatever its state (add-walkin-visit-checkout design D11).
// `?add=product` is a product-only sale just created: its product picker opens with it (add-product-lines
// task 7.3).
export default async function SalePage({
  params,
  searchParams,
}: {
  readonly params: Promise<{ id: string }>;
  readonly searchParams: Promise<{ add?: string }>;
}) {
  const { id } = await params;
  const { add } = await searchParams;
  return <SaleScreen id={id} openProducts={add === 'product'} />;
}
