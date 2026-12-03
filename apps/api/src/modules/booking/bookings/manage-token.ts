import { createHash } from 'node:crypto';

import { Injectable } from '@nestjs/common';
import { BookingLimits } from '@point/shared';

import { AppConfig } from '../../../common/config/config.js';

// The client-made manage token of a booking (ADR-004 · D-BKG-11 · API-IDEM-03 · add-staff-booking design D1 / D5):
// 32 random bytes as base64url without padding, made by the browser and sent with the create. The API keeps only
// its SHA-256 as 64 lowercase hex characters (`bookings.manage_token_hash`); the link `SITE_ORIGIN/booking/<token>`
// is built from the raw token of the request, shown once and never stored or logged.

const TOKEN = new RegExp(`^[A-Za-z0-9_-]{${BookingLimits.MANAGE_TOKEN_LENGTH}}$`);

/** True for exactly 43 characters of `A-Z a-z 0-9 _ -`. */
export function isManageToken(raw: unknown): raw is string {
  return typeof raw === 'string' && TOKEN.test(raw);
}

/** The lowercase-hex SHA-256 of the raw token — what `manage_token_hash` stores. */
export function hashManageToken(raw: string): string {
  return createHash('sha256').update(raw, 'utf8').digest('hex');
}

/** `<origin>/booking/<token>` — the origin is `SITE_ORIGIN` (no trailing slash). */
export function manageUrl(origin: string, raw: string): string {
  return `${origin}/booking/${raw}`;
}

@Injectable()
export class ManageToken {
  constructor(private readonly config: AppConfig) {}

  validate(raw: unknown): raw is string {
    return isManageToken(raw);
  }

  hash(raw: string): string {
    return hashManageToken(raw);
  }

  url(raw: string): string {
    return manageUrl(this.config.env.SITE_ORIGIN, raw);
  }
}
