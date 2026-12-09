import { createHash, timingSafeEqual } from 'node:crypto';

import {
  type CanActivate,
  type ExecutionContext,
  Injectable,
  SetMetadata,
  UseGuards,
  applyDecorators,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ErrorCode } from '@point/shared';
import type { Request } from 'express';

import { AppConfig } from '../../../common/config/config.js';
import { clientIp } from '../../../common/http/client-ip.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { RateLimiter } from './rate-limiter.js';
import { StaffSessions } from './staff-sessions.js';

// The per-address limit of the public JSON endpoints (API-LIM-01 · P8-RULE-13 · owner PB-B = A ·
// add-public-website-pages design D2): one `public:read` counter of 60 requests a minute per address,
// shared by every 60-class public endpoint. A request with a valid staff session is not counted; a
// request with `X-Internal-Key` equal to `INTERNAL_SSR_KEY` is not counted where the route says
// `ssr: 'exempt'`; any other value of the header is ignored. The `public-media` bucket is separate.

// The two limits of the website booking's GET and POST lookups join the counter (add-public-booking-modal
// design D7 · owner PB-B · PB-D = A): `public:availability` 120 a minute per address for P3.PUB.02 – 04 and
// `public:read` 60 a minute for P3.PUB.01, 05 and 07, both shared with the other public routes of the class; the two
// create buckets are counted by the create itself (`booking:create:ip` takes its limit from the setting
// `booking.public_rate_limit_per_hour`, `booking:create:phone` is 3 an hour).

export const PUBLIC_LIMIT_METADATA = 'point:public-limit';
/** The one counter of the 60-per-minute public class. */
export const PUBLIC_READ_BUCKET = 'public:read';
export const PUBLIC_READ_LIMIT = 60;
export const PUBLIC_READ_WINDOW_SECONDS = 60;
/** The counter of the availability lookups of the booking modal: 120 a minute (design D7). */
export const PUBLIC_AVAILABILITY_BUCKET = 'public:availability';
export const PUBLIC_AVAILABILITY_LIMIT = 120;
/** The two counters of a website create (design D7); the IP limit is the setting, so only the window is fixed here. */
/** The counter of the public media path: 600 a minute per address, apart from the 60-class (add-attachments-upload design D10). */
export const PUBLIC_MEDIA_BUCKET = 'public-media';
export const PUBLIC_MEDIA_LIMIT = 600;
export const BOOKING_CREATE_IP_BUCKET = 'booking:create:ip';
export const BOOKING_CREATE_PHONE_BUCKET = 'booking:create:phone';
export const BOOKING_CREATE_PHONE_LIMIT = 3;
export const BOOKING_CREATE_WINDOW_SECONDS = 3_600;
export const INTERNAL_KEY_HEADER = 'X-Internal-Key';

/** The limit and window of the buckets a guard counts. */
const GUARDED_BUCKETS: Readonly<Record<string, { limit: number; windowSeconds: number }>> = {
  [PUBLIC_READ_BUCKET]: { limit: PUBLIC_READ_LIMIT, windowSeconds: PUBLIC_READ_WINDOW_SECONDS },
  [PUBLIC_AVAILABILITY_BUCKET]: {
    limit: PUBLIC_AVAILABILITY_LIMIT,
    windowSeconds: PUBLIC_READ_WINDOW_SECONDS,
  },
  [PUBLIC_MEDIA_BUCKET]: { limit: PUBLIC_MEDIA_LIMIT, windowSeconds: PUBLIC_READ_WINDOW_SECONDS },
};

export interface PublicLimitOptions {
  readonly ssr: 'exempt' | 'counted';
}

/** Counts the request in `bucket` (`public:read` 60 / min, `public:availability` 120 / min, per IP); the guard is bound with the decorator. */
export const PublicLimit = (
  bucket: string,
  options: PublicLimitOptions,
): MethodDecorator & ClassDecorator => {
  if (!(bucket in GUARDED_BUCKETS)) throw new Error(`PublicLimit: unknown bucket ${bucket}`);
  return applyDecorators(
    SetMetadata(PUBLIC_LIMIT_METADATA, { bucket, ...options }),
    UseGuards(PublicLimitGuard),
  );
};

/** Constant-time equality of two secrets of any length (digests have one length). */
function sameSecret(sent: string, expected: string): boolean {
  const digest = (value: string) => createHash('sha256').update(value).digest();
  return timingSafeEqual(digest(sent), digest(expected));
}

@Injectable()
export class PublicLimitGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly limiter: RateLimiter,
    private readonly sessions: StaffSessions,
    private readonly config: AppConfig,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const declared = this.reflector.getAllAndOverride<
      ({ bucket: string } & PublicLimitOptions) | undefined
    >(PUBLIC_LIMIT_METADATA, [context.getHandler(), context.getClass()]);
    if (declared === undefined) return true;
    const req = context.switchToHttp().getRequest<Request>();
    if (await this.sessions.hasValidSession(req.header('cookie'))) return true;
    const key = req.header(INTERNAL_KEY_HEADER);
    if (
      declared.ssr === 'exempt' &&
      key !== undefined &&
      sameSecret(key, this.config.env.INTERNAL_SSR_KEY)
    ) {
      return true;
    }
    const ip =
      clientIp(
        req.socket.remoteAddress,
        req.header('X-Forwarded-For'),
        this.config.env.TRUSTED_PROXY_HOPS,
      ) ?? 'unknown';
    const { limit, windowSeconds } = GUARDED_BUCKETS[declared.bucket] ?? {
      limit: PUBLIC_READ_LIMIT,
      windowSeconds: PUBLIC_READ_WINDOW_SECONDS,
    };
    const hit = this.limiter.hit(declared.bucket, ip, limit, windowSeconds);
    if (hit.allowed) return true;
    throw new ProblemException(ErrorCode.RATE_LIMITED, 429, {
      extensions: { retry_after: hit.retryAfter },
      headers: { 'Retry-After': String(hit.retryAfter) },
    });
  }
}
