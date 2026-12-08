import { LeaveInboxList } from '../../components/leave/LeaveInboxList';
import { registerInboxTab } from '../inbox/registry';
import { useLeaveInboxCount } from './inbox';

// The *Leave* tab of the approvals inbox (add-leave-requests spec "Pending leaves appear in the approvals
// inbox" · design D10 · add-notifications-inbox design D12): order 20, shown to a holder of `leave.approve` at
// any branch; its count is the number of pending leaves the user may decide, own left out. Imported once, by
// `lib/inbox/tabs.ts`.
registerInboxTab({
  key: 'leave',
  labelKey: 'team.nav.leave',
  order: 20,
  visible: (can) => can('leave.approve'),
  useCount: useLeaveInboxCount,
  List: LeaveInboxList,
});
