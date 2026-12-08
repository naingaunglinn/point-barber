// A deliberate sign-out in progress (the user menu and the More screen). The API revokes the session on
// `POST /auth/logout`, and the realtime gateway then tells this page that its own session was revoked
// (`session.revoked`, reason 1). That event can reach the socket before the POST answers, and its handler
// goes to the login screen with `return_to` — a revocation that came from elsewhere. A sign-out the user
// asked for lands on exactly `/login?reason=1`, so `signOut()` raises this flag first and the realtime
// handler stands aside while it is up (e2e auth-session 8.7, red on #329 on 7/Dec/2026). The next page is
// a full navigation, so the flag is never lowered by the app; the tests lower it.
let signingOut = false;

export function beginSignOut(): void {
  signingOut = true;
}

export function isSigningOut(): boolean {
  return signingOut;
}

/** Tests only: a new document starts with the flag down. */
export function resetSigningOutForTests(): void {
  signingOut = false;
}
