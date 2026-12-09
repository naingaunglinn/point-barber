// The client-made manage token (ADR-004 · D-BKG-11 · API-IDEM-03 · add-staff-booking design D12): 32 random
// bytes as base64url without padding — 43 characters of `A-Z a-z 0-9 _ -`. One per logical submit.

const BYTES = 32;

export function newManageToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(BYTES));
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}
