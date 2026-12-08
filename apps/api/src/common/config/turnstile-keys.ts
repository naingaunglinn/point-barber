// Cloudflare's published Turnstile test secrets (https://developers.cloudflare.com/turnstile/troubleshooting/testing/):
// always passes, always fails, and token already spent. They are the local and CI defaults of
// `.env.example` (add-public-booking-modal design D3 · CG-SEC-05 · owner PB-A (a) = A, 17/Nov/2026). Public by
// design, so a deployment that used one would let any bot through: the API refuses to start in `staging` or
// `production` with one (env.schema.ts), and the hostname check of the verifier is skipped only for them
// (their answers name a fixed placeholder host).
export const PUBLISHED_TURNSTILE_TEST_SECRETS: readonly string[] = [
  '1x0000000000000000000000000000000AA',
  '2x0000000000000000000000000000000AA',
  '3x0000000000000000000000000000000AA',
];

/** Whether the configured secret is one of Cloudflare's published test secrets. */
export const isPublishedTestSecret = (secret: string): boolean =>
  PUBLISHED_TURNSTILE_TEST_SECRETS.includes(secret);
