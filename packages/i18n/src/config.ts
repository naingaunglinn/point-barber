// The two UI languages (D-PLT-03): Myanmar is the default — setting `system.default_language`
// 1 = MY (API Part 1).
export const LOCALES = ['my', 'en'] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = 'my';

/** One JSON file per namespace and language (design D6); feature changes add their own. */
export const NAMESPACES = [
  'common',
  'status',
  'error',
  'reason',
  'receipt',
  'devui',
  'auth',
  'today',
  'pos',
  'settings',
  // add-branch-management (task 1.9 — design D10).
  'branch',
  'maintenance',
  // `permission.<code>` (AD-L10N-02) — add-customer-management task 1.2 · add-service-catalogue task
  // 1.2: the first to merge creates it; each change adds its codes' labels.
  'permission',
  // add-attachments-upload task 1.2 — `attachment.field.<member>`, the labels of the 409 attachment_in_use.
  'attachment',
  // add-attendance-clock task 1.6 — design D11 (texts proposed for the owner's review, S18).
  'attendance',
  // add-leave-types task 1.8 — design D10 (texts proposed for the owner's review, S18).
  'leaveType',
  // add-attendance-clock task 1.6 — `me.nav.*`, the user-menu items (design D11; `me.nav.leave` and
  // `me.nav.schedule` of add-leave-requests / add-schedule-patterns join this file).
  'me',
  // add-customer-management task 4.1 — design D12 (texts proposed for the owner's review, S18).
  'customer',
  // add-employee-management task 1.8 — design D13 (texts: the brief's table, owner answer S18).
  'employee',
  'profile',
  'devices',
  'team',
  // add-pwa-install task 1.5 — design D8 (texts proposed for the owner's review, S18).
  'pwa',
  // add-receipts-list-lookup task 4.5 — Sales › Receipts (texts proposed in the pull request, owner RL7).
  'receipts',
  // add-service-eligibility task 4.6 — Settings › Eligibility (texts proposed for the owner's review, S18).
  'eligibility',
  // add-service-catalogue task 7.8 — design D11 (texts proposed for the owner's review, S18).
  'services',
  // add-booking-cancel-reasons task 4.6 — design D9 (texts proposed for the owner's review, S18).
  'cancelReason',
] as const;
export type Namespace = (typeof NAMESPACES)[number];

export function isLocale(value: unknown): value is Locale {
  return value === 'my' || value === 'en';
}
