import { describe, expect, it } from 'vitest';

import { REDACTED, redactText, scrubEvent, withoutQuery } from './scrub.js';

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
  const TOKEN = 'k3J9xQw2LmN8pRt5VbYc7ZaD1fGhE4sUoI6yXnTq0Ae';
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
