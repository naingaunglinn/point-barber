import { BranchDetailScreen } from './branch-detail-screen';

// `cacheComponents` is on for the whole app (add-public-website-pages design D6 · R1): the staff tree reads the cookie, the
// address or the session on every request and caches nothing, so this segment may block instead of prerendering a shell.
export const instant = false;

// /settings/branches/[id] — a branch: the form in edit or read-only mode, the status action in the header
// (add-branch-management design D9).
export default async function BranchPage({ params }: { readonly params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <BranchDetailScreen id={id} />;
}
