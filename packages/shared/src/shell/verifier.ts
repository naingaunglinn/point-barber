// The Google hand-off secrets (ADR-005 decision 4 · P1.AUTH.06): a 32-byte random verifier the app keeps
// in memory, and its challenge, the SHA-256 of the verifier's text as base64url (PKCE S256 style, RFC
// 7636). The URL carries only the challenge; the API hashes the verifier it is sent the same way.
// Both work in a browser and in Node: the Web Crypto API is reached through `globalThis`, because this
// package is compiled without the DOM library.

interface WebCrypto {
  getRandomValues(bytes: Uint8Array): Uint8Array;
  readonly subtle: { digest(algorithm: 'SHA-256', data: Uint8Array): Promise<ArrayBuffer> };
}

const isWebCrypto = (value: unknown): value is WebCrypto =>
  typeof value === 'object' &&
  value !== null &&
  'getRandomValues' in value &&
  typeof value.getRandomValues === 'function' &&
  'subtle' in value &&
  typeof value.subtle === 'object';

function webCrypto(): WebCrypto {
  const found: unknown = Reflect.get(globalThis, 'crypto');
  if (!isWebCrypto(found)) throw new Error('The Web Crypto API is not available');
  return found;
}

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/** RFC 4648 §5, without padding. */
function toBase64Url(bytes: Uint8Array): string {
  let text = '';
  for (let at = 0; at < bytes.length; at += 3) {
    const chunk = ((bytes[at] ?? 0) << 16) | ((bytes[at + 1] ?? 0) << 8) | (bytes[at + 2] ?? 0);
    const left = bytes.length - at;
    text += ALPHABET.charAt((chunk >> 18) & 63) + ALPHABET.charAt((chunk >> 12) & 63);
    if (left > 1) text += ALPHABET.charAt((chunk >> 6) & 63);
    if (left > 2) text += ALPHABET.charAt(chunk & 63);
  }
  return text;
}

/** 32 random bytes from `crypto.getRandomValues`, base64url: 43 characters. */
export function createVerifier(): string {
  return toBase64Url(webCrypto().getRandomValues(new Uint8Array(32)));
}

/** `base64url(SHA-256(verifier))`: 43 characters. A verifier is ASCII (base64url), so its text is its bytes. */
export async function challengeOf(verifier: string): Promise<string> {
  const bytes = new Uint8Array(verifier.length);
  for (let at = 0; at < verifier.length; at += 1) {
    const code = verifier.charCodeAt(at);
    if (code > 0x7f) throw new RangeError('A verifier is base64url text');
    bytes[at] = code;
  }
  return toBase64Url(new Uint8Array(await webCrypto().subtle.digest('SHA-256', bytes)));
}
