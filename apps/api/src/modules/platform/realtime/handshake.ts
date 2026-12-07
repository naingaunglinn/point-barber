import type { IncomingMessage, ServerResponse } from 'node:http';

import { Inject, Injectable } from '@nestjs/common';
import { ErrorCode, SESSION_REQUEST_LIMIT, SESSION_REQUEST_WINDOW_SECONDS } from '@point/shared';
import type { Logger } from 'pino';

import { Clock } from '../../../common/clock/clock.js';
import { AppConfig } from '../../../common/config/config.js';
import { problemBody } from '../../../common/http/problem-body.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { RequestContext } from '../../../common/http/request-context.js';
import { uuidV7 } from '../../../common/http/uuid-v7.js';
import { LOGGER } from '../../../common/logging/logger.js';
import { RateLimiter } from '../rate-limit/rate-limiter.js';
import { MaintenanceGate } from '../settings/maintenance-gate.js';
import { SocketSessions } from './ports.js';

// The Engine.IO handshake (API-RT-01 · API-AUTH-01 / 02 · ADR-005 · P1-RULE-04 · add-realtime-gateway design
// D6). Engine.IO answers `/rt` from the HTTP server before Express, so the request id middleware, the guards
// and `ProblemFilter` never run for it; this middleware does their work for the first request of a connection
// (no `sid`; the WebSocket upgrade included): Origin → the session (through the port) → the per-session cap →
// the maintenance step. The answers are `application/problem+json`, built by the function `ProblemFilter` uses.

/** Who the handshake belongs to; `connectMiddleware` reads it from the request. */
export interface Handshake {
  readonly user_id: string;
  readonly session_id: string;
  readonly employee_id: string;
}

/** The handshake of a request that passed `HandshakeGuard`; `socket.request` is that request. */
export const handshakes = new WeakMap<IncomingMessage, Handshake>();

type Next = (error?: unknown) => void;

/** True for a later request of a connection (it carries the `sid` Engine.IO gave): already authenticated. */
function carriesSid(req: IncomingMessage): boolean {
  if (req.url === undefined) return false;
  return new URL(req.url, 'http://engine.local').searchParams.has('sid');
}

@Injectable()
export class HandshakeGuard {
  constructor(
    private readonly config: AppConfig,
    private readonly sessions: SocketSessions,
    private readonly limiter: RateLimiter,
    private readonly maintenance: MaintenanceGate,
    private readonly clock: Clock,
    @Inject(LOGGER) private readonly log: Logger,
  ) {}

  /** The Express-style middleware for `server.engine.use`. */
  middleware(): (req: IncomingMessage, res: ServerResponse, next: Next) => void {
    return (req, res, next) => {
      if (carriesSid(req)) {
        next();
        return;
      }
      const requestId = uuidV7(this.clock.now().getTime());
      this.check(req, requestId).then(
        (handshake) => {
          handshakes.set(req, handshake);
          next();
        },
        (error: unknown) => {
          this.refuse(res, error, requestId);
        },
      );
    };
  }

  private async check(req: IncomingMessage, requestId: string): Promise<Handshake> {
    // 1. Origin: exactly `APP_ORIGIN`, before any database read; no `Referer`, no custom header.
    if (req.headers.origin !== this.config.env.APP_ORIGIN) {
      throw new ProblemException(ErrorCode.CSRF, 403);
    }
    // 2. The session: the raw Cookie header goes through the port, `auth` reads it (P1-RULE-04 steps 2 – 4).
    const state = await this.sessions.resolve(req.headers.cookie);
    if (state.kind === 'unknown') throw new ProblemException(ErrorCode.UNAUTHENTICATED, 401);
    if (state.kind === 'revoked') {
      throw new ProblemException(ErrorCode.SESSION_REVOKED, 401, {
        extensions: { reason: state.reason },
      });
    }
    // 3. A handshake is one request of the session cap (API-LIM-03); a refused one is not counted.
    const cap = this.limiter.hit(
      'session',
      state.session_id,
      SESSION_REQUEST_LIMIT,
      SESSION_REQUEST_WINDOW_SECONDS,
    );
    if (!cap.allowed) {
      throw new ProblemException(ErrorCode.RATE_LIMITED, 429, {
        extensions: { retry_after: cap.retryAfter },
        headers: { 'Retry-After': String(cap.retryAfter) },
      });
    }
    // 4. The maintenance step, in the context the session guard would have filled (design D6a).
    await RequestContext.run(
      {
        request_id: requestId,
        user_id: state.user_id,
        session_id: state.session_id,
        employee_id: state.employee_id,
      },
      () => this.maintenance.assertOpen(),
    );
    return { user_id: state.user_id, session_id: state.session_id, employee_id: state.employee_id };
  }

  private refuse(res: ServerResponse, error: unknown, requestId: string): void {
    let problem: ProblemException;
    if (error instanceof ProblemException) {
      problem = error;
    } else {
      // The detail goes to the log, never to the client (API-ERR-02).
      this.log.error({ request_id: requestId, err: error }, 'realtime handshake failed');
      problem = new ProblemException(ErrorCode.INTERNAL_ERROR, 500);
    }
    res.writeHead(problem.status, {
      'Content-Type': 'application/problem+json',
      'X-Request-Id': requestId,
      ...problem.options.headers,
    });
    res.end(JSON.stringify(problemBody(this.config.env.SITE_ORIGIN, problem, requestId)));
  }
}
