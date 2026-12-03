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

export const PUBLIC_LIMIT_METADATA = 'point:public-limit';
/** The one counter of the 60-per-minute public class. */
export const PUBLIC_READ_BUCKET = 'public:read';
export const PUBLIC_READ_LIMIT = 60;
export const PUBLIC_READ_WINDOW_SECONDS = 60;
export const INTERNAL_KEY_HEADER = 'X-Internal-Key';

export interface PublicLimitOptions {
  readonly ssr: 'exempt' | 'counted';
}

/** Counts the request in `bucket` (60 / min / IP); the guard is bound with the decorator. */
export const PublicLimit = (
  bucket: string,
  options: PublicLimitOptions,
): MethodDecorator & ClassDecorator =>
  applyDecorators(
    SetMetadata(PUBLIC_LIMIT_METADATA, { bucket, ...options }),
    UseGuards(PublicLimitGuard),
  );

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
    const hit = this.limiter.hit(
      declared.bucket,
      ip,
      PUBLIC_READ_LIMIT,
      PUBLIC_READ_WINDOW_SECONDS,
    );
    if (hit.allowed) return true;
    throw new ProblemException(ErrorCode.RATE_LIMITED, 429, {
      extensions: { retry_after: hit.retryAfter },
      headers: { 'Retry-After': String(hit.retryAfter) },
    });
  }
}
