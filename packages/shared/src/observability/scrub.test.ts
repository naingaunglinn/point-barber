import { describe, expect, it } from 'vitest';

import {
  REDACTED,
  REDACTED_KEYS,
  redactSignedUrls,
  redactText,
  redactTokenPaths,
  scrubEvent,
  withoutQuery,
} from './scrub.js';

// add-staging-deploy tasks 3.4 / 4.1 — the `beforeSend` of the API and the web app (design D9 / D10 ·
// CG-OBS-03): spec "No secret or personal data reaches Sentry".

describe('scrubEvent (task 3.4)', () => {
  const event = {
    message: 'send failed for aung@point.test, code 48213907',
    request: {
      url: 'https://app.point.test/api/v1/_fixtures/boom?email=aung@point.test&code=48213907',
      method: 'GET',
      cookies: { point_session: 'tok' },
      headers: { cookie: 'point_session=tok', 'x-internal-key': 'k' },
      data: '{"email":"aung@point.test"}',
      query_string: 'email=aung@point.test',
      env: { REMOTE_ADDR: '203.0.113.7' },
    },
    exception: { values: [{ type: 'Error', value: 'send failed for aung@point.test' }] },
    user: { ip_address: '203.0.113.7' },
    extra: { token: 't', params: 'p', kept: 1 },
    contexts: { cookie: 'c', runtime: { name: 'node' } },
    breadcrumbs: [{ message: 'GET /x?code=1' }],
    tags: { request_id: 'r' },
  };

  it('keeps the URL without its query string and the method only', () => {
    expect(scrubEvent(event).request).toStrictEqual({
      url: 'https://app.point.test/api/v1/_fixtures/boom',
      method: 'GET',
    });
  });

  it('replaces e-mail addresses and runs of 8 or more digits', () => {
    const scrubbed = scrubEvent(event);
    expect(scrubbed.message).toBe(`send failed for ${REDACTED}, code ${REDACTED}`);
    expect(scrubbed.exception?.values?.[0]?.value).toBe(`send failed for ${REDACTED}`);
  });

  it('drops the user, the breadcrumbs and every key of the redaction list', () => {
    const scrubbed = scrubEvent(event);
    expect(scrubbed.user).toBeUndefined();
    expect(scrubbed.breadcrumbs).toBeUndefined();
    expect(scrubbed.extra).toStrictEqual({ kept: 1 });
    expect(scrubbed.contexts).toStrictEqual({ runtime: { name: 'node' } });
    expect(scrubbed.tags).toStrictEqual({ request_id: 'r' });
  });

  it('leaves nothing of the secrets anywhere in the event', () => {
    const text = JSON.stringify(scrubEvent(event));
    for (const secret of [
      'aung@point.test',
      '48213907',
      'point_session',
      'x-internal-key',
      '203.0.113.7',
    ]) {
      expect(text).not.toContain(secret);
    }
  });

  it.each([
    ['09 7712 3456', 'customer 09 7712 3456 not found'],
    ['09-7712-3456', 'customer 09-7712-3456 not found'],
    ['+95 9 7712 3456', 'customer +95 9 7712 3456 not found'],
    ['+959771234567', 'customer +959771234567 not found'],
    ['0977123456', 'customer 0977123456 not found'],
  ])('replaces a Myanmar mobile number written as %s', (phone, text) => {
    const redacted = redactText(text);
    expect(redacted).toBe(`customer ${REDACTED} not found`);
    expect(redacted).not.toContain(phone);
  });

  it('keeps a date and a time readable', () => {
    expect(redactText('closed on 2026-10-05 at 21:05')).toBe('closed on 2026-10-05 at 21:05');
  });

  it('keeps a short number (an id, a status) readable', () => {
    expect(redactText('status 500 at step 1234567')).toBe('status 500 at step 1234567');
    expect(withoutQuery('/a#b')).toBe('/a');
  });

  it('drops a form value sent as the request body', () => {
    const scrubbed = scrubEvent({ request: { url: 'https://app.point.test/login', data: 'x' } });
    expect(scrubbed.request).toStrictEqual({ url: 'https://app.point.test/login' });
  });
});

// add-receivables task 1.6 — P5-RULE-19 · CG-OBS-03: the Sentry `beforeSend` drops the amounts and the
// reason of a receivable from `extra` and `contexts`.
describe('scrubEvent · receivable amounts and reason (add-receivables task 1.6)', () => {
  const KEYS = ['principal_amount', 'installment_amount', 'amount', 'reason', 'balance_amount'];

  it.each(KEYS)('drops %s from extra and contexts', (key) => {
    const scrubbed = scrubEvent({
      extra: { [key]: 'PAY-1', kept: 1 },
      contexts: { [key]: 'PAY-2', runtime: { name: 'node' } },
    });
    expect(scrubbed.extra).toStrictEqual({ kept: 1 });
    expect(scrubbed.contexts).toStrictEqual({ runtime: { name: 'node' } });
  });
});

// add-attendance-clock task 2.4 — the Sentry hooks of the API and the web app (design D8 · P5-RULE-17 ·
// CG-OBS-03 · owner AC-S1 = A): the branch QR token (`t` of the poster address, `qr_token`) and the
// positions never reach an error report. The web app keeps no breadcrumbs (maxBreadcrumbs 0) and
// `scrubEvent` drops any that arrive, so the `t` parameter of a navigation breadcrumb cannot leave either.
describe('scrubEvent · branch QR token and positions (add-attendance-clock task 2.4)', () => {
  const TOKEN = `${'Tq7x'.repeat(10)}Tq7`;
  const KEYS = [
    'qr_token',
    'latitude',
    'longitude',
    'clock_in_latitude',
    'clock_in_longitude',
    'clock_out_latitude',
    'clock_out_longitude',
  ];

  it.each(KEYS)('drops %s from extra and contexts', (key) => {
    const scrubbed = scrubEvent({
      extra: { [key]: 16.8004, kept: 1 },
      contexts: { [key]: 96.15, runtime: { name: 'node' } },
    });
    expect(scrubbed.extra).toStrictEqual({ kept: 1 });
    expect(scrubbed.contexts).toStrictEqual({ runtime: { name: 'node' } });
  });

  it('cuts the t parameter from the page URL, a message and an exception value', () => {
    const scrubbed = scrubEvent({
      message: `GET /clock?t=${TOKEN} failed`,
      request: { url: `https://app.point.test/clock?t=${TOKEN}`, method: 'GET' },
      exception: { values: [{ value: `bad ${`https://app.point.test/clock?x=1&t=${TOKEN}`}` }] },
      breadcrumbs: [{ category: 'navigation', data: { to: `/clock?t=${TOKEN}` } }],
    });
    expect(scrubbed.request?.url).toBe('https://app.point.test/clock');
    expect(JSON.stringify(scrubbed)).not.toContain(TOKEN);
    expect(scrubbed.breadcrumbs).toBeUndefined();
  });

  it('leaves a short t value and other parameters readable', () => {
    expect(redactText('GET /x?t=5&page=2')).toBe('GET /x?t=5&page=2');
  });
});

// add-staff-booking task 1.6 — D-BKG-11 · P3-RULE-10 · CG-OBS-03 · design D10: the manage token of a booking and
// the captcha token of the website booking (#63) never reach an error report.
describe('scrubEvent · manage and captcha tokens (add-staff-booking task 1.6)', () => {
  it.each(['manage_token', 'captcha_token'])('drops %s from extra and contexts', (key) => {
    const scrubbed = scrubEvent({
      extra: { [key]: 'A'.repeat(43), kept: 1 },
      contexts: { [key]: 'B'.repeat(43), runtime: { name: 'node' } },
    });
    expect(scrubbed.extra).toStrictEqual({ kept: 1 });
    expect(scrubbed.contexts).toStrictEqual({ runtime: { name: 'node' } });
  });

  it('the one list holds both keys', () => {
    expect(REDACTED_KEYS).toContain('manage_token');
    expect(REDACTED_KEYS).toContain('captcha_token');
  });
});

// add-salaries-pay-tab task 1.9 — P5-RULE-19 · CG-OBS-03: the Sentry `beforeSend` drops a salary, the
// shares and the withdraw reason from `extra` and `contexts`.
describe('scrubEvent · salary and shares (add-salaries-pay-tab task 1.9)', () => {
  const KEYS = ['basic_salary_amount', 'percent', 'shares', 'archive_reason', 'salary'];

  it.each(KEYS)('drops %s from extra and contexts', (key) => {
    const scrubbed = scrubEvent({
      extra: { [key]: 300000, kept: 1 },
      contexts: { [key]: 300000, runtime: { name: 'node' } },
    });
    expect(scrubbed.extra).toStrictEqual({ kept: 1 });
    expect(scrubbed.contexts).toStrictEqual({ runtime: { name: 'node' } });
  });
});

// add-attachments-upload task 3.10 — "Links, keys and file contents never reach a log or an audit row"
// (CG-SEC-10 · design D9): a presigned link in a message or a log field loses its signature.
describe('redactSignedUrls (add-attachments-upload task 3.10)', () => {
  const LINK =
    'http://localhost:9000/point/att/2026/10/x/original.png?X-Amz-Algorithm=AWS4-HMAC-SHA256' +
    '&X-Amz-Credential=minio%2F20261005%2Fus-east-1%2Fs3%2Faws4_request&X-Amz-Expires=300' +
    '&X-Amz-Security-Token=tok123&X-Amz-Signature=abcdef0123456789&x-amz-signedheaders=host';

  it('drops the signature, the credential and the token, and keeps the rest of the link', () => {
    const text = redactSignedUrls(`failed ${LINK} again`);
    for (const secret of ['abcdef0123456789', 'minio%2F2026', 'tok123'])
      expect(text).not.toContain(secret);
    expect(text).toContain('X-Amz-Expires=300');
    expect(text).toContain('X-Amz-Signature=[redacted]');
    expect(text.endsWith(' again')).toBe(true);
  });

  it('is applied to an error message by scrubEvent', () => {
    const event = scrubEvent({ exception: { values: [{ value: `GET ${LINK} timed out` }] } });
    expect(event.exception?.values?.[0]?.value).not.toContain('abcdef0123456789');
  });

  it('puts the three members on the redaction list of keys', () => {
    expect(REDACTED_KEYS).toEqual(
      expect.arrayContaining(['x-amz-signature', 'x-amz-credential', 'x-amz-security-token']),
    );
  });
});

// add-public-booking-modal task 2.1 — P3-RULE-10 · CG-OBS-03 · design D10: the manage token (T2 = 43 × `B`) is
// never in a path that reaches a log or a report; the whole segment goes, whatever sticks to it.
describe('redactTokenPaths (task 2.1)', () => {
  const T2 = 'B'.repeat(43);

  it.each([
    [`/api/v1/public/bookings/${T2}`, '/api/v1/public/bookings/***'],
    [`/api/v1/public/bookings/${T2}/nothing`, '/api/v1/public/bookings/***/nothing'],
    [`/my/booking/${T2}`, '/my/booking/***'],
    [`/en/booking/${T2}`, '/en/booking/***'],
    [`/booking/${T2}`, '/booking/***'],
    [`https://point.test/en/booking/${T2}`, 'https://point.test/en/booking/***'],
  ])('%s -> %s', (path, expected) => {
    expect(redactTokenPaths(path)).toBe(expected);
  });

  it('drops the query of an address through withoutQuery, and the token stays out of the rest', () => {
    expect(redactTokenPaths(withoutQuery(`/en/booking/${T2}?new=1`))).toBe('/en/booking/***');
  });

  it.each([`${T2}.`, `${T2})`, `${T2}%0A`, `${T2}${'B'.repeat(10)}`, 'BBBBBBBBBB'])(
    'takes the whole segment: %s',
    (segment) => {
      expect(redactTokenPaths(`/api/v1/public/bookings/${segment}`)).toBe(
        '/api/v1/public/bookings/***',
      );
      expect(redactTokenPaths(`/my/booking/${segment}`)).toBe('/my/booking/***');
    },
  );

  it('redacts inside a sentence and stops at a space or a quote', () => {
    expect(redactTokenPaths(`GET /en/booking/${T2} 404 "/my/booking/${T2}"`)).toBe(
      'GET /en/booking/*** 404 "/my/booking/***"',
    );
  });

  it('leaves the read paths of the options and the create path alone', () => {
    for (const path of [
      '/api/v1/public/booking/options',
      '/api/v1/public/booking/availability/dates',
      '/api/v1/public/booking/quote',
      '/api/v1/public/bookings',
      '/en/book',
    ]) {
      expect(redactTokenPaths(path)).toBe(path);
    }
  });

  it('scrubEvent applies it to the event URL, the transaction, the message and the exception values', () => {
    const scrubbed = scrubEvent({
      message: `render failed at /en/booking/${T2}`,
      transaction: `GET /en/booking/${T2}`,
      request: { url: `https://point.test/en/booking/${T2}?new=1`, method: 'GET' },
      exception: { values: [{ value: `404 /api/v1/public/bookings/${T2}%0A` }] },
    });
    expect(scrubbed.message).toBe('render failed at /en/booking/***');
    expect(scrubbed.transaction).toBe('GET /en/booking/***');
    expect(scrubbed.request?.url).toBe('https://point.test/en/booking/***');
    expect(scrubbed.exception?.values?.[0]?.value).toBe('404 /api/v1/public/bookings/***');
    expect(JSON.stringify(scrubbed)).not.toContain(T2);
  });
});
