import {
  type BusinessDate,
  type Instant,
  type Locale,
  type MoneyProfile,
  formatDate,
  formatDateTime,
  formatMoney,
  moneyFromWire,
} from '@point/shared';

// How the detail drawer writes a value of a change line (add-audit-log-screen AL6 ★ · AD-FMT-01 – 03): by the
// suffix of the field name — `*_amount` as money, `*_at` as a date and time, `*_date` as a date, a boolean as
// Yes / No, null as "—"; anything else as it is. A masked value ("•••") is plain text and stays as it is.

export const NOTHING = '—';

export interface AuditValueWords {
  readonly locale: Locale;
  readonly profile: MoneyProfile;
  readonly yes: string;
  readonly no: string;
}

const WHOLE = /^-?\d+$/;
const DATE_TIME = /^\d{4}-\d{2}-\d{2}T/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function formatAuditValue(field: string, value: unknown, words: AuditValueWords): string {
  if (value === null || value === undefined) return NOTHING;
  if (typeof value === 'boolean') return value ? words.yes : words.no;
  try {
    if (field.endsWith('_amount')) {
      if (typeof value === 'number' && Number.isSafeInteger(value)) {
        return formatMoney(moneyFromWire(value), { locale: words.locale, profile: words.profile });
      }
      if (typeof value === 'string' && WHOLE.test(value)) {
        return formatMoney(moneyFromWire(Number(value)), {
          locale: words.locale,
          profile: words.profile,
        });
      }
    }
    if (field.endsWith('_at') && typeof value === 'string' && DATE_TIME.test(value)) {
      return formatDateTime(value as Instant, { locale: words.locale });
    }
    if (field.endsWith('_date') && typeof value === 'string' && DATE.test(value)) {
      return formatDate(value as BusinessDate, { locale: words.locale });
    }
  } catch {
    // A value the formatter refuses is shown as it is.
  }
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return String(value);
  return JSON.stringify(value);
}
