import { InboxScreen } from './inbox-screen';

// /approvals — the approvals inbox (add-notifications-inbox design D12 · AD-NTF-04): one tab per change
// that registered one; the 403 page when the user may see none.
export default function ApprovalsPage() {
  return <InboxScreen />;
}
