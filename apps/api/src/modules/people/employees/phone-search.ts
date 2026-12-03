import { normalizeDigits } from '@point/shared';

// The phone branch of the employee search (add-employee-management design D8 · reading 8): both sides
// are reduced to digits and a leading `0` is read as `95`, so `09 7800 0010`, `+95 9 7800 0010` and
// `978000010` find the same number. The stored side is computed in SQL with the same rule.

/** The digits a search text asks for at least before the phone branch runs. */
export const PHONE_SEARCH_MIN_DIGITS = 3;

/** `+95 9 7800 0010` → `95978000010`; `09 7800 0010` → `95978000010`; Myanmar digits count. */
export function phoneDigits(text: string): string {
  const digits = normalizeDigits(text).replace(/\D/g, '');
  return digits.startsWith('0') ? `95${digits.slice(1)}` : digits;
}

/** The digits to match against the stored phone, or null when the text has too few for a phone. */
export function phoneSearchDigits(text: string): string | null {
  const digits = phoneDigits(text);
  return normalizeDigits(text).replace(/\D/g, '').length >= PHONE_SEARCH_MIN_DIGITS ? digits : null;
}
