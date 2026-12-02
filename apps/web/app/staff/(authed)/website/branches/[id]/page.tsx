import { WebsiteBranchScreen } from './branch-screen';

// `cacheComponents` is on for the whole app (add-public-website-pages design D6 · R1): the staff tree reads the cookie, the
// address or the session on every request and caches nothing, so this segment may block instead of prerendering a shell.
export const instant = false;

// /website/branches/[id] — a branch on the website: the public card, the weekly hours and the closures
// (add-website-management design D15).
export default async function WebsiteBranchPage({
  params,
}: {
  readonly params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <WebsiteBranchScreen id={id} />;
}
