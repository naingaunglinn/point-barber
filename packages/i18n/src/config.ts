// The two UI languages (D-PLT-03): Myanmar is the default — setting `system.default_language`
// 1 = MY (API Part 1).
export const LOCALES = ['my', 'en'] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = 'my';

/**
 * One JSON file per namespace and language (design D6); feature changes add their own.
 * Keep sorted; new entries go in their sorted place. `messages.test.ts` fails when this list differs
 * from the files in `messages/en`.
 */
export const NAMESPACES = [
  'adjustment_reasons',
  'attachment',
  'attendance',
  'audit',
  'auth',
  'booking',
  'branch',
  'calendar',
  'cancelReason',
  'commission',
  'common',
  'customer',
  'devices',
  'devui',
  'discounts',
  'earnings',
  'eligibility',
  'employee',
  'error',
  'field',
  'inbox',
  'leave',
  'leaveType',
  'maintenance',
  'me',
  'money',
  'nav',
  'notification',
  'permission',
  'pos',
  'prices',
  'product_categories',
  'products',
  'profile',
  'purchases',
  'pwa',
  'reason',
  'receipt',
  'receipts',
  'report',
  'reports',
  'role',
  'roles',
  'schedule',
  'search',
  'services',
  'settings',
  'site',
  'status',
  'stock',
  'suppliers',
  'team',
  'today',
  'transfers',
  'warning',
  'website',
] as const;
export type Namespace = (typeof NAMESPACES)[number];

export function isLocale(value: unknown): value is Locale {
  return value === 'my' || value === 'en';
}
