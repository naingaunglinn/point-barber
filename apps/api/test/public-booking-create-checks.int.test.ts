import { ErrorCode } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { ProblemException } from '../src/common/http/problem.exception.js';
import { RateLimiter } from '../src/modules/platform/index.js';
import {
  CaptchaVerifier,
  type CaptchaResult,
} from '../src/modules/booking/public/captcha-verifier.js';
import {
  type PublicCreateAdmission,
  PublicBookingCreate,
} from '../src/modules/booking/public/public-booking-create.js';
import { Changes } from './builders/availability-changes.js';
import { NOW } from './builders/availability.js';
import { T2, T3, bookingBody, freshToken } from './helpers/booking-create.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';
import { storeSetting } from './helpers/settings.js';
import { FixedClock } from './helpers/test-app.js';

// add-public-booking-modal tasks 6.1 · 6.3 (tests first — the limits and the bot check of P3.PUB.06): the checks of design
// D6 steps 1 – 9 that come before the booking transaction, in their order: a repeated token before any counter, the
// address counter (PB-C), the schema's 400, the honeypot, the bot check, the phone counter, the services cap and the
// branch (P3-RULE-04 #1 · #2 · P3-RULE-10 · D-BKG-21 · API-IDEM-03 · API-LIM-01). They run against the service with a fake
// `CaptchaVerifier` (`cf-ok` accepted, `cf-bad` refused, `cf-slow` unavailable) and a fresh limiter per test; the route
// and the 200 / 201 answers are tested with the booking itself. Clock: Monday 05/Oct/2026 10:00:00 AM MMT.
const { employees, services } = FIXTURE_IDS;
const IP = '203.0.113.10';
const OTHER_IP = '198.51.100.7';
const clock = new FixedClock(NOW);
const at = (time: string) => new Date(`2026-10-05T${time}+06:30`);

class FakeCaptcha extends CaptchaVerifier {
  readonly calls: string[] = [];
  override verify(token: string): Promise<CaptchaResult> {
    this.calls.push(token);
    if (token.startsWith('cf-ok')) return Promise.resolve('ok');
    if (token === 'cf-slow') return Promise.resolve('unavailable');
    return Promise.resolve('failed');
  }
}

const fake = new FakeCaptcha();
let s: SeededApp;
let create: PublicBookingCreate;

beforeAll(async () => {
  s = await seededApp(clock, { overrides: [{ provide: CaptchaVerifier, useValue: fake }] });
  create = s.app.get(PublicBookingCreate);
  await new Changes(s, s.prisma).revert();
  // BK-HLA: Ma Hla · B3 · Ko Min · Shop · 05/Oct/2026 3:00 – 3:30 PM · Haircut 8,000 · token T2.
  const cookie = (await s.signIn('E002')).cookie;
  const made = await s.http
    .post('/api/v1/bookings')
    .set('Cookie', cookie)
    .send(
      bookingBody({
        manage_token: T2,
        booked_employee_id: employees.E005,
        starts_at: '2026-10-05T15:00:00+06:30',
        phone: '09 4600 3344',
        customer_name: 'Ma Hla',
      }),
    );
  expect(made.status).toBe(201);
}, 120_000);
afterAll(() => s.close());
beforeEach(() => {
  clock.set(NOW);
  s.app.get(RateLimiter).reset();
  fake.calls.length = 0;
});

/** A website create body — Ma Hla's; each member can be changed. A fresh token unless one is given. */
const body = (change: Record<string, unknown> = {}): Record<string, unknown> => ({
  captcha_token: 'cf-ok',
  website: '',
  manage_token: freshToken(),
  branch: 'B3',
  location_type: 1,
  employee_id: employees.E005,
  starts_at: '2026-10-06T15:00:00+06:30',
  items: [{ service_id: services.HAIRCUT }],
  name: 'Ma Hla',
  phone: '09 4600 3344',
  expected_total_amount: 8_000,
  ...change,
});
/** A phone number of its own, so the phone counter does not meet the address counter's scenarios. */
let seq = 1_000;
const own = (change: Record<string, unknown> = {}): Record<string, unknown> => {
  seq += 1;
  return body({ phone: `09 5${String(seq).padStart(4, '0')} 777`, ...change });
};

const admit = (raw: Record<string, unknown>, ip = IP): Promise<PublicCreateAdmission> =>
  create.admit(raw, { ip });
async function refusal(work: Promise<unknown>): Promise<ProblemException> {
  try {
    await work;
  } catch (error) {
    if (error instanceof ProblemException) return error;
    throw error;
  }
  throw new Error('the request was not refused');
}
const answer = (error: ProblemException) => [error.status, error.code];
const written = async () => ({
  bookings: await s.prisma.bookings.count(),
  customers: await s.prisma.customers.count(),
  audit: await s.prisma.audit_events.count(),
});

describe('add-public-booking-modal · booking · A repeated website create is answered before any limit', () => {
  it('Scenario: BK-HLA again with a used captcha token — the stored booking, no verify call, not counted after 10 attempts', async () => {
    for (let i = 0; i < 10; i += 1) await admit(own());
    fake.calls.length = 0;
    const replay = body({
      manage_token: T2,
      starts_at: '2026-10-05T15:00:00+06:30',
      captcha_token: 'cf-used',
    });
    const first = await admit(replay);
    expect(first.kind).toBe('replay');
    expect(fake.calls).toStrictEqual([]);
    // the 11th counted attempt of the hour is still refused: the replay was not counted, and ten were
    expect(answer(await refusal(admit(own())))).toStrictEqual([429, ErrorCode.RATE_LIMITED]);
  });

  it('Scenario: the branch code in another letter case and the phone typed another way are the same booking', async () => {
    const replay = await admit(
      body({
        manage_token: T2,
        starts_at: '2026-10-05T15:00:00+06:30',
        branch: 'b3',
        phone: '+95946003344',
      }),
    );
    expect(replay.kind).toBe('replay');
  });

  it('Scenario: T2 with 4:00 PM is 422 idempotency_mismatch — also after 10 attempts this hour, not 429', async () => {
    for (let i = 0; i < 10; i += 1) await admit(own());
    const refused = await refusal(
      admit(body({ manage_token: T2, starts_at: '2026-10-05T16:00:00+06:30' })),
    );
    expect(answer(refused)).toStrictEqual([422, ErrorCode.IDEMPOTENCY_MISMATCH]);
    expect(fake.calls).toHaveLength(10);
  });
});

describe('add-public-booking-modal · booking · Ten create attempts an hour from one address', () => {
  it('Scenario: the eleventh at 10:55:00 AM is 429 with retry_after 300 and no verify call', async () => {
    clock.set(at('10:00:00'));
    await admit(own());
    for (let i = 1; i < 9; i += 1) {
      clock.set(at(`10:0${String(i)}:00`));
      await admit(own());
    }
    clock.set(at('10:50:00'));
    await admit(own());
    fake.calls.length = 0;
    clock.set(at('10:55:00'));
    const refused = await refusal(admit(own()));
    expect(answer(refused)).toStrictEqual([429, ErrorCode.RATE_LIMITED]);
    expect(refused.options.extensions).toMatchObject({ retry_after: 300 });
    expect(refused.options.headers).toMatchObject({ 'Retry-After': '300' });
    expect(fake.calls).toStrictEqual([]);
  });

  it('Scenario: the window moves — 11:00:01 AM is processed', async () => {
    clock.set(at('10:00:00'));
    await admit(own());
    for (let i = 1; i < 10; i += 1) {
      clock.set(at(`10:${String(i * 5).padStart(2, '0')}:00`));
      await admit(own());
    }
    clock.set(at('11:00:01'));
    expect((await admit(own())).kind).toBe('checked');
  });

  it('Scenario: a broken body counts — ten phone "12" bodies are 400 phone_invalid, the eleventh is 429', async () => {
    for (let i = 0; i < 10; i += 1) {
      const refused = await refusal(admit(body({ phone: '12' })));
      expect(answer(refused)).toStrictEqual([400, ErrorCode.PHONE_INVALID]);
    }
    expect(answer(await refusal(admit(own())))).toStrictEqual([429, ErrorCode.RATE_LIMITED]);
  });

  it('Scenario: another limit set by the admin — the setting at 3 refuses the 4th attempt', async () => {
    await storeSetting(s, 'booking.public_rate_limit_per_hour', 3);
    try {
      for (let i = 0; i < 3; i += 1) await admit(own());
      expect(answer(await refusal(admit(own())))).toStrictEqual([429, ErrorCode.RATE_LIMITED]);
    } finally {
      await storeSetting(s, 'booking.public_rate_limit_per_hour', 10);
    }
  });

  it('Scenario: another address has its own counter', async () => {
    for (let i = 0; i < 10; i += 1) await admit(own());
    expect((await admit(own(), OTHER_IP)).kind).toBe('checked');
  });
});

describe('add-public-booking-modal · booking · The bot check refuses a filled honeypot and a failed captcha with one answer', () => {
  it('Scenario: a filled honeypot and a failed captcha are 403 captcha_failed with the same members', async () => {
    const before = await written();
    const trap = await refusal(admit(own({ website: 'http://spam.example' })));
    const bad = await refusal(admit(own({ captcha_token: 'cf-bad' })));
    expect([answer(trap), answer(bad)]).toStrictEqual([
      [403, ErrorCode.CAPTCHA_FAILED],
      [403, ErrorCode.CAPTCHA_FAILED],
    ]);
    expect(trap.options).toStrictEqual(bad.options);
    expect(trap.options.context).toBeUndefined();
    expect(trap.options.errors).toBeUndefined();
    expect(await written()).toStrictEqual(before);
  });

  it('Scenario: the slow verifier is 503 captcha_unavailable', async () => {
    const refused = await refusal(admit(own({ captcha_token: 'cf-slow' })));
    expect(answer(refused)).toStrictEqual([503, ErrorCode.CAPTCHA_UNAVAILABLE]);
  });

  it('Scenario: a honeypot of 1,000 characters is 403, one of 1,001 is 400', async () => {
    expect(answer(await refusal(admit(own({ website: 'x'.repeat(1_000) }))))).toStrictEqual([
      403,
      ErrorCode.CAPTCHA_FAILED,
    ]);
    expect(answer(await refusal(admit(own({ website: 'x'.repeat(1_001) }))))).toStrictEqual([
      400,
      ErrorCode.VALIDATION,
    ]);
  });

  it('Scenario: a captcha token of 2,048 characters is verified, 2,049 or empty is 400', async () => {
    const long = `cf-ok${'x'.repeat(2_043)}`;
    expect((await admit(own({ captcha_token: long }))).kind).toBe('checked');
    expect(fake.calls).toStrictEqual([long]);
    for (const captcha_token of [`${long}x`, '']) {
      expect(answer(await refusal(admit(own({ captcha_token }))))).toStrictEqual([
        400,
        ErrorCode.VALIDATION,
      ]);
    }
    expect(fake.calls).toHaveLength(1);
  });
});

describe('add-public-booking-modal · booking · Three create attempts an hour for one phone', () => {
  it('Scenario: the 4th attempt from 198.51.100.7 and the same number typed as +95946003344 is 429', async () => {
    for (const phone of ['09 4600 3344', '09-4600-3344', '+95946003344']) {
      expect((await admit(body({ phone }), OTHER_IP)).kind).toBe('checked');
    }
    const refused = await refusal(admit(body({ phone: '959 4600 3344' }), OTHER_IP));
    expect(answer(refused)).toStrictEqual([429, ErrorCode.RATE_LIMITED]);
    expect(refused.options.extensions).toMatchObject({ retry_after: 3_600 });
  });

  it('Scenario: failed captchas are not counted for the phone', async () => {
    for (let i = 0; i < 3; i += 1) {
      await refusal(admit(body({ captcha_token: 'cf-bad', phone: '09 4600 5566' })));
    }
    for (let i = 0; i < 3; i += 1) {
      expect((await admit(body({ phone: '09 4600 5566' }))).kind).toBe('checked');
    }
  });
});

describe('add-public-booking-modal · booking · A website booking has at most the configured number of services', () => {
  const items = (count: number) =>
    Array.from({ length: count }, () => ({ service_id: services.HAIRCUT }));

  it('Scenario: five items are processed, six are 422 too_many_services, 101 are 400 and counted', async () => {
    expect((await admit(own({ items: items(5) }))).kind).toBe('checked');
    expect(answer(await refusal(admit(own({ items: items(6) }))))).toStrictEqual([
      422,
      ErrorCode.TOO_MANY_SERVICES,
    ]);
    expect(answer(await refusal(admit(own({ items: items(101) }))))).toStrictEqual([
      400,
      ErrorCode.VALIDATION,
    ]);
  });

  it('Scenario: an unknown branch B9 is 404 after the counters, and nothing is written', async () => {
    const before = await written();
    expect(answer(await refusal(admit(own({ branch: 'B9' }))))).toStrictEqual([
      404,
      ErrorCode.NOT_FOUND,
    ]);
    expect(await written()).toStrictEqual(before);
  });

  it('Scenario: the checked answer carries the body, the normalised phone and the branch', async () => {
    const result = await admit(body({ manage_token: T3, branch: 'b3', phone: '09 4600 7788' }));
    expect(result).toMatchObject({
      kind: 'checked',
      phone: '+95946007788',
      branch: { id: FIXTURE_IDS.branches.B3 },
    });
  });
});
