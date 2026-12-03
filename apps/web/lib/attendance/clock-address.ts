import { QR_TOKEN_MAX_LENGTH, QR_TOKEN_MIN_LENGTH } from '@point/shared';

// The poster address (P5-RULE-17 · AD-QR-02 · add-attendance-clock design D9, reading 18): the scanner
// accepts a code only when its text is `<APP_ORIGIN>/clock?t=<token>` with a token of 43 – 64 base64url
// characters; anything else is "not valid" and is never opened or sent. Pure, so every case is a unit test.

const TOKEN = new RegExp(`^[A-Za-z0-9_-]{${QR_TOKEN_MIN_LENGTH},${QR_TOKEN_MAX_LENGTH}}$`);

/** A token of the shape the API accepts (43 – 64 base64url characters). */
export function isClockToken(token: string): boolean {
  return TOKEN.test(token);
}

/** The token of a scanned code, or `null` when the text is not a clock-in address of this app. */
export function tokenOfClockAddress(text: string, origin: string): string | null {
  if (!URL.canParse(text)) return null;
  const url = new URL(text);
  if (url.origin !== origin || url.pathname !== '/clock') return null;
  const token = url.searchParams.get('t');
  return token !== null && isClockToken(token) ? token : null;
}
