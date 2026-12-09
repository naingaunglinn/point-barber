import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { type ReportedRequest, ErrorReporter } from '../src/common/observability/error-reporter.js';
import { CaptchaVerifier } from '../src/modules/booking/public/captcha-verifier.js';
import { PublicBookingView } from '../src/modules/booking/public/public-booking-view.js';
import { E, S, T2, type BookingWorld, bookingWorld } from './helpers/booking-create.js';
import { FakeCaptcha } from './helpers/captcha.js';

// add-public-booking-modal task 2.5 — the log canary (P3-RULE-10 · D-BKG-11 · CG-OBS-01 · CG-OBS-03 · CG-SEC-06): while BK-HLA
// is created with T2, the captcha token `cf-ok-canary` and `09 4600 3344`, read, and unmatched token paths are hit (also
// `<T2>)` and `<T2>%0A`) and a 500 is forced on the token route, the captured API log lines and the error reports hold none
// of those strings. The Caddy lines and the web container's output are read by the edge run of the end-to-end part.
const CANARY = ['cf-ok-canary', '09 4600 3344', '+95946003344', '4600 3344'];
const reports: {
  message: string;
  tags: Readonly<Record<string, string>>;
  request?: ReportedRequest;
}[] = [];
let w: BookingWorld;

beforeAll(async () => {
  w = await bookingWorld(undefined, {
    overrides: [{ provide: CaptchaVerifier, useValue: new FakeCaptcha() }],
  });
  w.s.app.get(ErrorReporter).use({
    capture: (error, tags, request) =>
      reports.push({ message: String(error), tags, ...(request === undefined ? {} : { request }) }),
    close: () => Promise.resolve(true),
  });
}, 120_000);
afterAll(() => w.close());

describe('add-public-booking-modal · booking · The manage token never reaches a log, an error report or the audit — the canary', () => {
  it('Scenario: create, read, unmatched paths and a 500 leave no T2, captcha token or phone in the logs or the reports', async () => {
    const created = await w.s.http.post('/api/v1/public/bookings').send({
      captcha_token: 'cf-ok-canary',
      manage_token: T2,
      branch: 'B3',
      location_type: 1,
      employee_id: E.E005,
      starts_at: '2026-10-05T15:00:00+06:30',
      items: [{ service_id: S.HAIRCUT }],
      name: 'Ma Hla',
      phone: '09 4600 3344',
      expected_total_amount: 8_000,
    });
    expect(created.status).toBe(201);
    expect((await w.s.http.get(`/api/v1/public/bookings/${T2}`)).status).toBe(200);
    for (const path of [`${T2})`, `${T2}%0A`, `${T2}/nothing`]) {
      await w.s.http.get(`/api/v1/public/bookings/${path}`);
    }
    const view = w.s.app.get(PublicBookingView);
    const failing = vi.spyOn(view, 'toDto').mockRejectedValueOnce(new Error('canary failure'));
    const broken = await w.s.http.get(`/api/v1/public/bookings/${T2}`);
    failing.mockRestore();
    expect(broken.status).toBe(500);

    const lines = JSON.stringify(w.s.logs);
    const seen = JSON.stringify(reports);
    for (const secret of [T2, ...CANARY]) {
      expect(lines).not.toContain(secret);
      expect(seen).not.toContain(secret);
    }
    // The token routes are named by their template, never by the token. A path no route matches (`<T2>/nothing`) is
    // answered by the not-found route, so its line names `/api*path`; `redactTokenPaths` on a bare path is pinned by
    // the unit tests of tasks 2.1 / 2.2.
    expect(lines).toContain('/api/v1/public/bookings/:token');
    expect(lines).toContain('/api*path');
    expect(reports.map((report) => report.request?.url)).toStrictEqual([
      expect.stringMatching(/\/api\/v1\/public\/bookings\/(:token|\*\*\*)$/),
    ]);
  });
});
