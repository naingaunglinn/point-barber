import { Controller, Get, Header, HttpCode, HttpStatus, Post, Req, Res } from '@nestjs/common';
import {
  ErrorCode,
  type HandoffBody,
  type HandoffConfirmBody,
  type HandoffConfirmQuery,
  type MeResponse,
  handoffBodySchema,
  handoffConfirmBodySchema,
  handoffConfirmQuerySchema,
} from '@point/shared';
import type { Request, Response } from 'express';

import { Public } from '../../../common/access/public.decorator.js';
import { AppConfig } from '../../../common/config/config.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { ZBody, ZQuery } from '../../../common/http/zod-validation.pipe.js';
import { Audited } from '../../platform/index.js';
import { MeService } from '../me/me.service.js';
import { SESSION_COOKIE, readCookie, sessionCookie } from '../session/session-cookie.js';
import { rateLimited } from '../sign-in/outcome.js';
import { requestMeta } from '../sign-in/sign-in.service.js';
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

  /** The confirm page of the installed iPhone app asks which device the sign-in was started on. */
  @Get('confirm')
  @Header('Cache-Control', 'no-store')
  @Public()
  async confirmInfo(
    @ZQuery(handoffConfirmQuerySchema) query: HandoffConfirmQuery,
  ): Promise<{ device_label: string | null }> {
    const outcome = await this.handoff.confirmInfo(query.ticket, requestMeta());
    if (outcome.kind === 'rate_limited') throw rateLimited(outcome.retryAfter);
    if (outcome.kind === 'invalid') {
      throw new ProblemException(ErrorCode.HANDOFF_INVALID, HttpStatus.UNAUTHORIZED);
    }
    return { device_label: outcome.deviceLabel };
  }

  /** Continue creates and parks the session; Cancel ends the flow as a failed sign-in. One use. */
  @Post('confirm')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @Public()
  @Audited({ actions: ['login.failed'] })
  async confirm(
    @ZBody(handoffConfirmBodySchema) body: HandoffConfirmBody,
  ): Promise<{ location: string }> {
    const outcome = await this.handoff.decide(body.ticket, body.decision, requestMeta());
    if (outcome.kind === 'rate_limited') throw rateLimited(outcome.retryAfter);
    if (outcome.kind === 'invalid') {
      throw new ProblemException(ErrorCode.HANDOFF_INVALID, HttpStatus.UNAUTHORIZED);
    }
    return { location: outcome.location };
  }
}
