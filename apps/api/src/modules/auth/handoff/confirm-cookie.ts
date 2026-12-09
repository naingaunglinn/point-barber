// The cookie that binds the confirm step of the installed iPhone app to the browser that finished Google
// (P1.AUTH.04 · P1.AUTH.07 · ADR-005 Amendment 08/Dec/2026, owner B): a random id, HttpOnly, only sent to
// the hand-off paths, valid until the flow's 5 minutes end. A start link made by someone else cannot set it
// in another browser, so the confirm answer can only come from the browser that signed in.

export const CONFIRM_COOKIE = 'point_handoff_confirm';
/** The API is served under `/api/v1` on the app's own origin (ADR-009). */
export const CONFIRM_COOKIE_PATH = '/api/v1/auth/handoff';

const attributes = (maxAge: number, secure: boolean): string[] => [
  `Max-Age=${maxAge}`,
  `Path=${CONFIRM_COOKIE_PATH}`,
  'HttpOnly',
  ...(secure ? ['Secure'] : []),
  'SameSite=Lax',
];

/** The `Set-Cookie` value that sets the confirm id for `maxAge` seconds. */
export const confirmCookie = (id: string, maxAge: number, secure: boolean): string =>
  [`${CONFIRM_COOKIE}=${id}`, ...attributes(maxAge, secure)].join('; ');

/** The `Set-Cookie` value that clears it (after Continue or Cancel). */
export const clearedConfirmCookie = (secure: boolean): string =>
  [`${CONFIRM_COOKIE}=`, ...attributes(0, secure)].join('; ');
