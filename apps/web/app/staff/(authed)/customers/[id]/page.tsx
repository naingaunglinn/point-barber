import { CustomerScreen } from './customer-screen';

// `cacheComponents` is on for the whole app (add-public-website-pages design D6 · R1): the staff tree reads the cookie, the
// address or the session on every request and caches nothing, so this segment may block instead of prerendering a shell.
export const instant = false;

// /customers/[id] — a customer: the header and the Overview (add-customer-management design D11).
export default async function CustomerPage({
  params,
}: {
  readonly params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <CustomerScreen id={id} />;
}
