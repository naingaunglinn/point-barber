import { LeaveRedirect } from './leave-redirect';

// /leave/<id> — the link a leave notification carries (AD-NAV-06 · Part 8): it opens the leave's drawer on
// Team › Leave for a holder of a leave code, else on My leave (add-leave-requests design D10).
export default async function LeavePage({ params }: Readonly<{ params: Promise<{ id: string }> }>) {
  const { id } = await params;
  return <LeaveRedirect id={id} />;
}
