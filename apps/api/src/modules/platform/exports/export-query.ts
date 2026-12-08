// The filter of an export as the audit row holds it (add-data-export design D5 · P8-RULE-20 · owner EX9 = B):
// a value that is a phone number is written as `***` and its last 3 digits, so the audit row keeps no full
// phone number. A phone-like value is digits, spaces, `+` and `-` with at least 6 digits.

const PHONE_LIKE = /^[\d\s+-]+$/;
/** A business date `YYYY-MM-DD` is digits and `-` too, but it is a filter, not a phone. */
const BUSINESS_DATE = /^\d{4}-\d{2}-\d{2}$/;

function isPhone(text: string): boolean {
  return (
    PHONE_LIKE.test(text) && !BUSINESS_DATE.test(text) && text.replaceAll(/\D/g, '').length >= 6
  );
}

function mask(value: unknown): unknown {
  if (typeof value === 'string' && isPhone(value)) {
    return `***${value.replaceAll(/\D/g, '').slice(-3)}`;
  }
  if (Array.isArray(value)) return value.map(mask);
  if (typeof value === 'object' && value !== null)
    return maskedQuery(value as Record<string, unknown>);
  return value;
}

export function maskedQuery(query: Readonly<Record<string, unknown>>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(query).map(([name, value]) => [name, mask(value)]));
}
