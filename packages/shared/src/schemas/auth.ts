import { z } from 'zod';

import { ErrorCode } from '../constants/error-codes.js';
import { catalogueCode } from './catalogue-code.js';

// Sign-in request schemas (P1.AUTH.01–03 · API-ERR-03 · design D4 · D7). Request schemas, so plain
// z.object: unknown members are stripped, never rejected (CG-API-03).

/**
 * Trimmed and lower-cased, then at most 255 characters (`too_big`, `maximum` 255), then an e-mail
 * address (`email_invalid`). The length check comes first, so a long address reports `too_big`.
 */
export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(255)
  .pipe(z.email(catalogueCode(ErrorCode.EMAIL_INVALID)));

/** 8 digits, a leading zero included (D-AUTH-04). */
export const otpCodeSchema = z.string().regex(/^[0-9]{8}$/, catalogueCode(ErrorCode.OTP_FORMAT));

/** P1.AUTH.01 `POST /v1/auth/otp/request` */
export const otpRequestSchema = z.object({ email: emailSchema });

/** P1.AUTH.02 `POST /v1/auth/otp/verify` */
export const otpVerifySchema = z.object({
  email: emailSchema,
  code: otpCodeSchema,
  device_label: z.string().max(255).optional(),
});

/** The clients of P1.AUTH.03: the browser redirect, the Android / Windows shell, the iPhone PWA. */
export const GOOGLE_CLIENTS = ['web', 'shell', 'pwa'] as const;
export type GoogleClient = (typeof GOOGLE_CLIENTS)[number];

/** `base64url(sha256(verifier))` and the verifier itself: 32 bytes → 43 characters (ADR-005). */
const handoffToken = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

/**
 * P1.AUTH.03 `GET /v1/auth/google/start`. `return_to` is checked against the app origin by the
 * service and dropped when it fails — never answered with 400 (D7). `client` is `web` (default),
 * `shell` or `pwa`; the last two need a `challenge` (add-android-shell · ADR-005 decision 4), and
 * `web` ignores one. A missing or malformed challenge is reported on `challenge`.
 */
export const googleStartQuerySchema = z
  .object({
    return_to: z.string().optional(),
    client: z.enum(GOOGLE_CLIENTS).default('web'),
    challenge: z.string().optional(),
  })
  .superRefine((query, ctx) => {
    if (query.client === 'web') return;
    if (!handoffToken.safeParse(query.challenge).success) {
      ctx.addIssue({ code: 'custom', path: ['challenge'] });
    }
  });

/** P1.AUTH.06 `POST /v1/auth/handoff` — the verifier the app kept in memory (`device_label` is not used). */
export const handoffBodySchema = z.object({
  verifier: handoffToken,
  /** The shell's one-time code from the deep link (owner A+B, 08/Dec/2026 — ADR-005 Amendment). */
  code: handoffToken.optional(),
  device_label: z.string().max(100).optional(),
});

/** `GET /v1/auth/handoff/confirm` — the one-time ticket in the address of the iPhone app's confirm page. */
export const handoffConfirmQuerySchema = z.object({ ticket: handoffToken });

/** `POST /v1/auth/handoff/confirm` — Continue makes the session, Cancel ends the sign-in. */
export const handoffConfirmBodySchema = z.object({
  ticket: handoffToken,
  decision: z.enum(['continue', 'cancel']),
});

export type OtpRequest = z.infer<typeof otpRequestSchema>;
export type OtpVerify = z.infer<typeof otpVerifySchema>;
export type GoogleStartQuery = z.infer<typeof googleStartQuerySchema>;
export type HandoffBody = z.infer<typeof handoffBodySchema>;
export type HandoffConfirmQuery = z.infer<typeof handoffConfirmQuerySchema>;
export type HandoffConfirmBody = z.infer<typeof handoffConfirmBodySchema>;
