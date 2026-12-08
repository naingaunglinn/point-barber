import { Controller, Header, HttpCode, HttpStatus, Post, Req, Res } from '@nestjs/common';
import {
  ErrorCode,
  type HandoffBody,
  type HandoffConfirmBody,
  type MeResponse,
  handoffBodySchema,
  handoffConfirmBodySchema,
} from '@point/shared';
import type { Request, Response } from 'express';

import { Public } from '../../../common/access/public.decorator.js';
import { AppConfig } from '../../../common/config/config.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { ZBody } from '../../../common/http/zod-validation.pipe.js';
import { Audited } from '../../platform/index.js';
import { MeService } from '../me/me.service.js';
import { SESSION_COOKIE, readCookie, sessionCookie } from '../session/session-cookie.js';
import { rateLimited } from '../sign-in/outcome.js';
import { requestMeta } from '../sign-in/sign-in.service.js';
import { CONFIRM_COOKIE, clearedConfirmCookie } from './confirm-cookie.js';
import { HandoffService } from './handoff.service.js';

// P1.AUTH.06 (design D6): validates, calls one service method and maps its outcome; no business
// decision here (CG-API-01). `@Public()` with the CSRF header required — the guard already refused a
// call without it with 403 `csrf`, and the parked session stays parked.
@Controller('v1/auth/handoff')
export class HandoffController {
  constructor(
    private readonly handoff: HandoffService,
    private readonly me: MeService,
    private readonly config: AppConfig,
  ) {}

  /** 202 `pending`, 200 with the `MeResponse` and the cookie, 401 `handoff_invalid`, 429. */
  @Post()
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @Public()
  @Audited({ actions: ['login.success', 'session.revoked'] })
  async collect(
    @ZBody(handoffBodySchema) body: HandoffBody,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<MeResponse | { status: 'pending' }> {
    const replacesToken = readCookie(req.header('cookie'), SESSION_COOKIE);
    const outcome = await this.handoff.collect(
      body.verifier,
      body.code,
      requestMeta(replacesToken === undefined ? {} : { replacesToken }),
    );
    switch (outcome.kind) {
      case 'pending':
        res.status(HttpStatus.ACCEPTED);
        return { status: 'pending' };
      case 'invalid':
        throw new ProblemException(ErrorCode.HANDOFF_INVALID, HttpStatus.UNAUTHORIZED);
      case 'rate_limited':
        throw rateLimited(outcome.retryAfter);
      case 'ok':
        res.append(
          'Set-Cookie',
          sessionCookie(outcome.token, this.config.env.SESSION_COOKIE_SECURE),
        );
        return this.me.build(outcome.userId, outcome.sessionId);
    }
  }

  /** P1.AUTH.07: Continue creates and parks the session, Cancel drops the flow; the cookie works once. */
  @Post('confirm')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @Public()
  @Audited({ actions: ['login.failed'] })
  async confirm(
    @ZBody(handoffConfirmBodySchema) body: HandoffConfirmBody,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ status: 'confirmed' | 'cancelled' }> {
    const outcome = await this.handoff.decide(
      readCookie(req.header('cookie'), CONFIRM_COOKIE),
      body.decision,
      requestMeta(),
    );
    if (outcome.kind === 'invalid') {
      throw new ProblemException(ErrorCode.HANDOFF_INVALID, HttpStatus.UNAUTHORIZED);
    }
    res.append('Set-Cookie', clearedConfirmCookie(this.config.env.SESSION_COOKIE_SECURE));
    return { status: outcome.kind };
  }
}
