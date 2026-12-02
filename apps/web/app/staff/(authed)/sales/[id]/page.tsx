import { SaleScreen } from './sale-screen';

// `cacheComponents` is on for the whole app (add-public-website-pages design D6 · R1): the staff tree reads the cookie, the
// address or the session on every request and caches nothing, so this segment may block instead of prerendering a shell.
export const instant = false;

// /sales/[id] — a sale by its link (AD-NAV-06), whatever its state (add-walkin-visit-checkout design D11).
export default async function SalePage({ params }: { readonly params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <SaleScreen id={id} />;
}
