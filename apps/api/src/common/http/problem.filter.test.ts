import type { ArgumentsHost } from '@nestjs/common';
import { ErrorCode, problemSchema } from '@point/shared';
import type { Logger } from 'pino';
import { describe, expect, it, vi } from 'vitest';

import type { AppConfig } from '../config/config.js';
import { ErrorReporter } from '../observability/error-reporter.js';
import { ProblemException } from './problem.exception.js';
import { ProblemFilter } from './problem.filter.js';
import { RequestContext } from './request-context.js';

// The problem body with top-level extension members (API-ERR-01 · API-ERR-02 · P1-RULE-03 ·
// P1-RULE-04 · API-LIM-02 · design D4 · D5) — add-foundation-auth-access task 1.1.
const REQUEST_ID = '0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e70';
const config = {
  env: { SITE_ORIGIN: 'https://point.test', APP_ORIGIN: 'https://app.point.test' },
} as unknown as AppConfig;
const log = { error: () => undefined } as unknown as Logger;

interface Sent {
  status?: number;
  type?: string;
  body?: Record<string, unknown>;
  headers: Record<string, string>;
}

interface FakeRequest {
  method: string;
  originalUrl: string;
  baseUrl?: string;
  route?: { path: string };
}

const BOOM: FakeRequest = { method: 'POST', originalUrl: '/api/v1/_fixtures/boom?code=1' };

function send(error: unknown, reporter = new ErrorReporter(), request: FakeRequest = BOOM): Sent {
  const sent: Sent = { headers: {} };
  const res = {
    getHeader: () => undefined,
    setHeader(name: string, value: string) {
      sent.headers[name] = value;
      return res;
    },
    status(code: number) {
      sent.status = code;
      return res;
    },
    type(type: string) {
      sent.type = type;
      return res;
    },
    send(text: string) {
      sent.body = JSON.parse(text) as Record<string, unknown>;
      return res;
    },
  };
  const host = {
    switchToHttp: () => ({
      getRequest: () => request,
      getResponse: () => res,
    }),
  } as unknown as ArgumentsHost;
  RequestContext.run({ request_id: REQUEST_ID }, () => {
    new ProblemFilter(config, reporter, log).catch(error, host);
  });
  return sent;
}

const base = (code: string, title: string, status: number) => ({
  type: `https://point.test/errors/${code}`,
  title,
  status,
  code,
  request_id: REQUEST_ID,
});

describe('ProblemFilter · extension members', () => {
  it('puts `until` of login_locked at the top level', () => {
    const sent = send(
      new ProblemException(ErrorCode.LOGIN_LOCKED, 401, {
        extensions: { until: '2026-10-01T15:25:00+06:30' },
      }),
    );
    expect(sent.status).toBe(401);
    expect(sent.body).toStrictEqual({
      ...base('login_locked', 'Login locked', 401),
      until: '2026-10-01T15:25:00+06:30',
    });
    expect(problemSchema.parse(sent.body)).toStrictEqual(sent.body);
  });

  it('puts `reason` of session_revoked at the top level', () => {
    const sent = send(
      new ProblemException(ErrorCode.SESSION_REVOKED, 401, { extensions: { reason: 4 } }),
    );
    expect(sent.body).toStrictEqual({
      ...base('session_revoked', 'Session revoked', 401),
      reason: 4,
    });
    expect(problemSchema.parse(sent.body)).toStrictEqual(sent.body);
  });

  it('puts `retry_after` of rate_limited at the top level and sends the Retry-After header', () => {
    const sent = send(
      new ProblemException(ErrorCode.RATE_LIMITED, 429, {
        extensions: { retry_after: 900 },
        headers: { 'Retry-After': '900' },
      }),
    );
    expect(sent.status).toBe(429);
    expect(sent.type).toBe('application/problem+json');
    expect(sent.headers).toStrictEqual({ 'Retry-After': '900' });
    expect(sent.body).toStrictEqual({
      ...base('rate_limited', 'Rate limited', 429),
      retry_after: 900,
    });
    expect(problemSchema.parse(sent.body)).toStrictEqual(sent.body);
  });

  it('adds no member and no header when the problem has none', () => {
    const sent = send(new ProblemException(ErrorCode.OTP_INVALID, 401));
    expect(sent.body).toStrictEqual(base('otp_invalid', 'Otp invalid', 401));
    expect(sent.headers).toStrictEqual({});
  });

  it('keeps the extension members next to detail, errors and context', () => {
    const sent = send(
      new ProblemException(ErrorCode.RATE_LIMITED, 429, {
        detail: 'Too many code requests',
        context: { bucket: 'otp:ip' },
        extensions: { retry_after: 1 },
      }),
    );
    expect(sent.body).toStrictEqual({
      ...base('rate_limited', 'Rate limited', 429),
      detail: 'Too many code requests',
      context: { bucket: 'otp:ip' },
      retry_after: 1,
    });
  });

  it('sends no extension member and no header on an unexpected failure', () => {
    const sent = send(new Error('boom'));
    expect(sent.body).toStrictEqual(base('internal_error', 'Internal error', 500));
    expect(sent.headers).toStrictEqual({});
  });
});

// add-staging-deploy task 3.4 — the capture filter (design D9 · CG-OBS-04): only a defect is reported.
describe('ProblemFilter · error reporting', () => {
  const reporting = (error: unknown, request?: FakeRequest) => {
    const capture = vi.fn();
    const reporter = new ErrorReporter();
    reporter.use({ capture, close: () => Promise.resolve(true) });
    send(error, reporter, request);
    return capture;
  };

  it('reports an unexpected failure (500) with the request id, the URL and the method', () => {
    const error = new Error('boom');
    const capture = reporting(error);
    expect(capture).toHaveBeenCalledOnce();
    expect(capture).toHaveBeenCalledWith(
      error,
      { request_id: REQUEST_ID },
      { url: 'https://app.point.test/api/v1/_fixtures/boom', method: 'POST' },
    );
  });

  // add-public-booking-modal task 2.2 · CG-OBS-03: the manage token is in no report URL.
  const T2 = 'B'.repeat(43);

  it('reports a matched token route as `***`, never the token', () => {
    const capture = reporting(new Error('boom'), {
      method: 'GET',
      originalUrl: `/api/v1/public/bookings/${T2}`,
      baseUrl: '',
      route: { path: '/api/v1/public/bookings/:token' },
    });
    expect(capture).toHaveBeenCalledWith(
      expect.any(Error),
      { request_id: REQUEST_ID },
      { url: 'https://app.point.test/api/v1/public/bookings/***', method: 'GET' },
    );
  });

  // add-public-booking-manage task 2.3 · CG-OBS-03: a route with words after `:token` reports them, never the token.
  it.each([
    ['availability/slots?date=2026-10-05&keep=x', 'availability/slots'],
    ['reschedule/preview', 'reschedule/preview'],
    ['cancel', 'cancel'],
  ])('reports the manage sub-route %s as `***/%s`, never the token', (tail, reported) => {
    const capture = reporting(new Error('boom'), {
      method: 'POST',
      originalUrl: `/api/v1/public/bookings/${T2}/${tail}`,
      baseUrl: '',
      route: { path: `/api/v1/public/bookings/:token/${reported}` },
    });
    expect(capture).toHaveBeenCalledWith(
      expect.any(Error),
      { request_id: REQUEST_ID },
      { url: `https://app.point.test/api/v1/public/bookings/***/${reported}`, method: 'POST' },
    );
  });

  it('reports an unmatched token path as `…/public/bookings/***`', () => {
    const capture = reporting(new Error('boom'), {
      method: 'GET',
      originalUrl: `/api/v1/public/bookings/${T2}%0A?x=1`,
    });
    expect(capture).toHaveBeenCalledWith(
      expect.any(Error),
      { request_id: REQUEST_ID },
      { url: 'https://app.point.test/api/v1/public/bookings/***', method: 'GET' },
    );
  });

  it.each([
    [ErrorCode.VALIDATION, 400],
    [ErrorCode.UNAUTHENTICATED, 401],
    [ErrorCode.NOT_FOUND, 404],
    [ErrorCode.RATE_LIMITED, 429],
  ] as const)('never reports %s (%i)', (code, status) => {
    expect(reporting(new ProblemException(code, status))).not.toHaveBeenCalled();
  });
});

// add-leave-types design D5 — the name index decides, so two simultaneous creates cannot both succeed.
describe('ProblemFilter · a taken leave-type name', () => {
  const uniqueViolation = (index: string) => ({
    code: 'P2002',
    meta: { driverAdapterError: { cause: { originalCode: '23505', constraint: { index } } } },
  });

  it('answers 409 already_exists for a violation of leave_types_name_active', () => {
    const sent = send(uniqueViolation('leave_types_name_active'));
    expect(sent.status).toBe(409);
    expect(sent.body).toMatchObject({ code: 'already_exists' });
  });

  it('does not take another index for it', () => {
    const sent = send(uniqueViolation('some_other_index'));
    expect(sent.body).not.toMatchObject({ code: 'already_exists' });
    expect(sent.status).toBe(500);
  });
});

// add-schedule-patterns design D4 — 23P01 from `schedule_shifts_no_overlap` → 409 `shift_overlap`.
describe('ProblemFilter · shift overlap', () => {
  const exclusion = (originalCode: string, constraint: string) =>
    Object.assign(new Error('raw query failed'), {
      code: 'P2010',
      meta: {
        driverAdapterError: {
          cause: {
            originalCode,
            originalMessage: `conflicting key value violates exclusion constraint "${constraint}"`,
          },
        },
      },
    });

  it('answers 409 shift_overlap for the shifts EXCLUDE (23P01)', () => {
    const sent = send(exclusion('23P01', 'schedule_shifts_no_overlap'));
    expect(sent.status).toBe(409);
    expect(sent.body).toStrictEqual(base('shift_overlap', 'Shift overlap', 409));
  });

  it('leaves another exclusion, and another SQLSTATE of that constraint, a defect (500)', () => {
    expect(send(exclusion('23P01', 'price_no_overlap')).status).toBe(500);
    expect(send(exclusion('23505', 'schedule_shifts_no_overlap')).status).toBe(500);
  });
});

// add-leave-requests design D5 — 23P01 from `leaves_no_overlap` → 409 `leave_overlap` (P2-RULE-09 · API-IDEM-05).
describe('ProblemFilter · leave overlap', () => {
  const exclusion = (originalCode: string, constraint: string) =>
    Object.assign(new Error('raw query failed'), {
      code: 'P2010',
      meta: {
        driverAdapterError: {
          cause: {
            originalCode,
            originalMessage: `conflicting key value violates exclusion constraint "${constraint}"`,
          },
        },
      },
    });

  it('answers 409 leave_overlap for the leaves EXCLUDE (23P01)', () => {
    const sent = send(exclusion('23P01', 'leaves_no_overlap'));
    expect(sent.status).toBe(409);
    expect(sent.body).toStrictEqual(base('leave_overlap', 'Leave overlap', 409));
  });

  it('leaves another exclusion, and another SQLSTATE of that constraint, a defect (500)', () => {
    expect(send(exclusion('23P01', 'price_no_overlap')).status).toBe(500);
    expect(send(exclusion('23505', 'leaves_no_overlap')).status).toBe(500);
  });
});
