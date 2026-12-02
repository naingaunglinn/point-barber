import { WebsiteBranchScreen } from './branch-screen';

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
