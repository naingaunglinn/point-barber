// The tabs of the approvals inbox, one import per change (add-notifications-inbox design D12): a change
// that adds a tab imports its module here, and that module calls `registerInboxTab`. Each module is listed
// in `apps/web/package.json` `sideEffects` too, or the bundler drops the bare import.
import '../leave/inbox-tab';
import '../purchases/inbox-tab';
