// The tabs of the approvals inbox, one import per change (add-notifications-inbox design D12): a change
// that adds a tab imports its module here, and that module calls `registerInboxTab`. Empty until the first
// change that owns a list (discount requests, leave, …) registers its tab.
export {};
