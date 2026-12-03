// Fixed values of the notifications inbox (add-notifications-inbox design D2 · D4 · D5 · CG-ARCH-09):
// code, not a setting. The retention and purge constants come with the purge job.

/** The longest `occurrence` key of an emit (P8-RULE-02 · design D5). */
export const OCCURRENCE_MAX_LENGTH = 120;

/**
 * Types whose rows are stored for a user who can no longer sign in — the one exception to the sign-in
 * filter of the recipients (P8-RULE-02 · research E11 · design D4).
 */
export const DELIVER_TO_INACTIVE: readonly string[] = ['account.deactivated'];
