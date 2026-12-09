import { PurchasesInboxList } from '../../components/purchases/PurchasesInboxList';
import { type InboxTab, registerInboxTab } from '../inbox/registry';
import { useWaitingPurchasesCount } from './inbox';

// The *Purchases* tab of the approvals inbox (add-purchases spec "The Approvals inbox lists purchases waiting to
// post" · design D11 · add-notifications-inbox design D12): order 60, shown to a holder of `purchase.post` at any
// branch; its count is the number of purchases waiting that the user may post, own left out. Imported once, by
// `lib/inbox/tabs.ts`.
export const PURCHASES_INBOX_TAB: InboxTab = {
  key: 'purchases',
  labelKey: 'inbox.tab.purchases',
  order: 60,
  visible: (can) => can('purchase.post'),
  useCount: useWaitingPurchasesCount,
  List: PurchasesInboxList,
};

registerInboxTab(PURCHASES_INBOX_TAB);
