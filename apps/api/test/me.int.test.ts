import { PERMISSIONS, meResponseSchema } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { RateLimiter } from '../src/modules/platform/index.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';
import { latestCode, requestCode, sessionCookieOf, verify } from './helpers/sign-in.js';

// add-foundation-auth-access tasks 5.7, 5.9 and 4.14 — access spec "GET /v1/me returns everything the
// app needs to start" and "A user sets their own interface language on their account"; the session
// and CSRF scenarios of group 4 repeated on the real endpoints (API-AUTH-05 · P1.ME.01 / 02 ·
// P1-RULE-06 · D-PLT-03 · design D13).
const mmt = (local: string) => new Date(`${local}+06:30`);
const { B1, B2, B3 } = FIXTURE_IDS.branches;
const U = FIXTURE_IDS.users;
const ME = '/api/v1/me';
let t: SeededApp;

beforeAll(async () => {
  t = await startSeededApp({ now: mmt('2026-10-05T10:42:00') });
});
afterAll(async () => {
  await t.close();
});

const me = (cookie: string) => t.http.get(ME).set('Cookie', cookie);

describe('add-foundation-auth-access · access · GET /v1/me returns everything the app needs to start', () => {
  it('Scenario: A branch manager', async () => {
    const hnin = await t.signIn('E002');
    const res = await me(hnin.cookie);
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(meResponseSchema.parse(res.body)).toBeDefined();
    // The Part 1 codes of the scenario plus the codes later parts give the seed Manager role (the
    // MANAGER list of base-seed.int.test.ts), sorted: a change that adds one adds its line, no count.
    expect(res.body.grants).toStrictEqual(
      [
        'attendance.create',
        'attendance.resolve',
        'attendance.update',
        'attendance.view',
        'attendance_qr.create',
        'attendance_qr.view',
        'audit.view',
        'booking.create',
        'booking.delete',
        'booking.update',
        'booking.view',
        'branch.view',
        'cashout.create',
        'cashout.delete',
        'cashout.return',
        'cashout.update',
        'cashout.view',
        'closing.close',
        'closing.view',
        'customer.create',
        'customer.update',
        'customer.view',
        'discount.approve',
        'discount.view',
        'eligibility.update',
        'eligibility.view',
        'employee.rating_update',
        'employee.view',
        'expense.create',
        'expense.update',
        'expense.view',
        'income.create',
        'income.update',
        'income.view',
        'leave.approve',
        'leave.create',
        'leave.delete',
        'leave.update',
        'leave.view',
        'payment.verify',
        'payment.view',
        'pnl.view',
        'price.view',
        'product.view',
        'purchase.create',
        'purchase.delete',
        'purchase.update',
        'purchase.view',
        'report_attendance_leave.view',
        'report_barber_performance.view',
        'report_bookings_customers.view',
        'report_closing_cash.view',
        'report_discounts_refunds.view',
        'report_payments.view',
        'report_sales.view',
        'report_stock.view',
        'role.assign',
        'sale.create',
        'sale.delete',
        'sale.finish_override',
        'sale.late_entry',
        'sale.override_price',
        'sale.view',
        'schedule.create',
        'schedule.delete',
        'schedule.update',
        'schedule.view',
        'service.update',
        'service.view',
        'settings.update',
        'settings.view',
        'stock.adjust',
        'stock.count',
        'stock.update',
        'stock.usage',
        'stock.view',
        'supplier.view',
        'transfer.create',
        'transfer.delete',
        'transfer.receive',
        'transfer.send',
        'transfer.update',
        'transfer.view',
        'visit.delete',
        'visit.update',
        'visit.view',
        'website.update',
        'website.view',
      ].map((code) => ({ code, scope_type: 2, branch_ids: [B3] })),
    );
    expect(res.body.branches_in_scope).toMatchObject([{ code: 'B3', name_en: 'Point 3.0' }]);
    expect(res.body.assigned_branch_ids).toStrictEqual([B3]);
    expect(res.body.effective).toStrictEqual({ show_own_earnings: false });
  });

  it('Scenario: The company admin', async () => {
    const res = await me((await t.signIn('E001')).cookie);
    const catalogue = (res.body.grants as { code: string }[]).filter(
      (g) => !g.code.startsWith('fixture.'),
    );
    // Every code of the catalogue, each once: the catalogue sync gives each new code to the
    // company-admin role (P1-RULE-12 · add-walkin-visit-checkout design D3) — owner 18/Nov/2026, #40.
    expect(catalogue.map((grant) => grant.code).sort()).toStrictEqual(
      PERMISSIONS.map((entry) => entry.code).sort(),
    );
    // customers "What each fixture person holds" — U Kyaw Zin: all four (add-customer-management) —
    // the four service codes (add-service-catalogue); booking "Four cancel-reason permission codes exist
    // at company level" — Scenario: The admin holds the four codes (Ma Hnin's list above and Ko Aung's
    // below hold none).
    expect(catalogue.map((grant) => grant.code)).toEqual(
      expect.arrayContaining([
        'customer.view',
        'customer.create',
        'customer.update',
        'customer.delete',
        'service.view',
        'service.create',
        'service.update',
        'service.delete',
        'booking_cancel_reason.view',
        'booking_cancel_reason.create',
        'booking_cancel_reason.update',
        'booking_cancel_reason.delete',
        // add-stock-levels-usage "Stock has four permission codes of this change" (Part 6 §10 · D-ROLE-09).
        'stock.view',
        'stock.update',
        'stock.usage',
        'stock.adjust',
        // add-cash-outs-returns "Five cash-out permission codes exist at branch level" (Part 7 §10 · D-ROLE-09).
        'cashout.view',
        'cashout.create',
        'cashout.update',
        'cashout.delete',
        'cashout.return',
        // add-stock-counts "Stock counts have one permission code" (Part 6 §10 · D-ROLE-09 · owner D9).
        'stock.count',
        // add-reports-sales "Seeds after the catalogue sync" (Part 8 §14 · D-ROLE-09): the five report codes.
        'report_sales.view',
        'report_barber_performance.view',
        'report_payments.view',
        'report_discounts_refunds.view',
        'report_closing_cash.view',
        // add-reports-operations "Seeds after the catalogue sync" (Part 8 §14): ⑧ ⑨ ⑩, never ⑦.
        'report_attendance_leave.view',
        'report_bookings_customers.view',
        'report_stock.view',
        // add-stock-transfers "Transfers have six permission codes" (Part 6 §10 · D-ROLE-09).
        'transfer.view',
        'transfer.create',
        'transfer.update',
        'transfer.delete',
        'transfer.send',
        'transfer.receive',
        // add-staff-booking "Four booking permission codes exist" (Part 3 §7 · D-ROLE-09).
        'booking.view',
        'booking.create',
        'booking.update',
        'booking.delete',
        // add-leave-requests "The leave module has five permission codes" (Part 2 §12 · D-ROLE-09).
        'leave.view',
        'leave.create',
        'leave.update',
        'leave.delete',
        'leave.approve',
        // add-attendance-records "The attendance module has four permission codes" (Part 5 §14 · D-ROLE-09).
        'attendance.view',
        'attendance.create',
        'attendance.update',
        'attendance.resolve',
        // add-audit-log-screen "The audit.view code opens the audit log …" (Part 8 §14 · D-AUD-01 · D-ROLE-09).
        'audit.view',
        // add-purchases "Purchases have five permission codes" (Part 6 §10 · D-ROLE-09).
        'purchase.view',
        'purchase.create',
        'purchase.update',
        'purchase.delete',
        'purchase.post',
        // add-product-catalogue "The Admin holds the twelve codes" (Part 6 §10 · D-ROLE-09).
        ...['product', 'supplier', 'stock_adjustment_reason'].flatMap((module) =>
          ['view', 'create', 'update', 'delete'].map((action) => `${module}.${action}`),
        ),
      ]),
    );
    // add-reports-operations "Seeds after the catalogue sync" (Part 8 §14): the four codes of reports ⑦ – ⑩ at
    // company scope — and Ma Hnin's list above holds ⑧ ⑨ ⑩ at B3, never `report_commission_payroll.view`.
    expect(
      catalogue
        .filter((grant) =>
          [
            'report_commission_payroll.view',
            'report_attendance_leave.view',
            'report_bookings_customers.view',
            'report_stock.view',
          ].includes(grant.code),
        )
        .map((grant) => grant.code)
        .sort(),
    ).toStrictEqual([
      'report_attendance_leave.view',
      'report_bookings_customers.view',
      'report_commission_payroll.view',
      'report_stock.view',
    ]);
    expect(
      catalogue.map((grant) => grant.code).filter((code) => code.startsWith('website.')),
    ).toStrictEqual(['website.update', 'website.view']);
    // services-pricing "Two eligibility codes exist" — the company admin holds both (add-service-eligibility).
    expect(
      catalogue.map((grant) => grant.code).filter((code) => code.startsWith('eligibility.')),
    ).toStrictEqual(['eligibility.update', 'eligibility.view']);
    for (const grant of catalogue) expect(grant).toMatchObject({ scope_type: 1, branch_ids: [] });
    expect((res.body.branches_in_scope as { id: string }[]).map((b) => b.id)).toStrictEqual([
      B1,
      B2,
      B3,
    ]);
  });

  it('Scenario: A barber — signed in from his Android phone', async () => {
    t.app.get(RateLimiter).reset();
    await requestCode(t, 'aung@point.test');
    const res = await verify(t, 'aung@point.test', (await latestCode(t, 'aung@point.test')) ?? '');
    expect(res.status).toBe(200);
    const again = await me(`point_session=${sessionCookieOf(res) ?? ''}`);
    for (const body of [res.body, again.body]) {
      expect(body).toMatchObject({
        // The Part 4 codes of the seed Barber role (add-walkin-visit-checkout design D3 · API Part 4 §9)
        // and its Part 3 customer.view / customer.create (add-customer-management task 1.3).
        grants: [
          // add-staff-booking "Four booking permission codes exist": the Barber holds `booking.view` only.
          { code: 'booking.view', scope_type: 2, branch_ids: [B3] },
          { code: 'customer.create', scope_type: 2, branch_ids: [B3] },
          { code: 'customer.view', scope_type: 2, branch_ids: [B3] },
          { code: 'sale.create', scope_type: 2, branch_ids: [B3] },
          { code: 'sale.late_entry', scope_type: 2, branch_ids: [B3] },
          { code: 'stock.usage', scope_type: 2, branch_ids: [B3] },
        ],
        user: { email: 'aung@point.test' },
        employee: { name_en: 'Ko Aung' },
        session: { device_label: 'Android · Chrome' },
      });
      expect(body.branches_in_scope).toMatchObject([{ code: 'B3' }]);
      // add-reports-sales / add-reports-operations "Seeds after the catalogue sync": Ko Aung holds none of the report codes.
      expect(
        (body.grants as { code: string }[]).filter((g) => g.code.startsWith('report_')),
      ).toStrictEqual([]);
      // add-stock-levels-usage "The barber records usage only": `stock.usage` and none of the other three.
      expect(
        (body.grants as { code: string }[]).filter((g) => g.code.startsWith('stock.')),
      ).toMatchObject([{ code: 'stock.usage' }]);
      // services-pricing "The Barber holds none" (add-service-catalogue design D3) and the Barber seed holds
      // no website code either (add-website-management task 1.2 — Part 8 §14), nor a product, supplier or
      // adjustment-reason code (add-product-catalogue "The Barber holds none" — Part 6 §10), nor an
      // eligibility code (add-service-eligibility task 1.2 — Part 2 §12).
      expect(
        (body.grants as { code: string }[]).filter((g) =>
          [
            'service.',
            'website.',
            'product.',
            'supplier.',
            'stock_adjustment_reason.',
            'eligibility.',
            'purchase.',
            'transfer.',
            'leave.',
            'attendance.',
            'audit.',
          ].some((prefix) => g.code.startsWith(prefix)),
        ),
      ).toStrictEqual([]);
    }
  });

  it('Scenario: An invited employee without a role, after her first sign-in', async () => {
    t.app.get(RateLimiter).reset();
    await requestCode(t, 'thida@point.test');
    const res = await verify(
      t,
      'thida@point.test',
      (await latestCode(t, 'thida@point.test')) ?? '',
    );
    expect(res.body).toMatchObject({ user: { status: 1 }, grants: [] });
    expect(res.body.branches_in_scope).toMatchObject([{ code: 'B3' }]);
  });

  it('Scenario: Settings and system blocks before the settings store exists', async () => {
    const res = await me((await t.signIn('E005')).cookie);
    expect(res.body.settings).toStrictEqual({
      'booking.slot_interval_minutes': 15,
      'booking.advance_window_days': 14,
      'sales.tax_enabled': false,
      'sales.service_charge_enabled': false,
      'closing.cash_difference_tolerance_amount': 0,
      'home_service.transport_fee_amount': 0,
      'system.default_language': 1,
      'system.upload_max_mb': 10,
      'receipt.printer_width_mm': 58,
      'receipt.auto_print': false,
      'leave.half_day_cutoff_time': '13:00',
    });
    expect(res.body.system).toStrictEqual({
      maintenance: false,
      server_time: '2026-10-05T10:42:00+06:30',
      default_language: 1,
    });
    expect(res.body.today_branch_id).toBeNull();
  });

  it("Scenario: Own-earnings flag follows the employee's override", async () => {
    const aung = await t.signIn('E004');
    const min = await t.signIn('E005');
    expect((await me(aung.cookie)).body.effective).toStrictEqual({ show_own_earnings: false });
    await t.prisma.employees.update({
      where: { id: FIXTURE_IDS.employees.E004 },
      data: { show_own_earnings: true },
    });
    expect((await me(aung.cookie)).body.effective).toStrictEqual({ show_own_earnings: true });
    expect((await me(min.cookie)).body.effective).toStrictEqual({ show_own_earnings: false });
  });

  it('Scenario: Reading is not audited', async () => {
    const res = await me((await t.signIn('E004')).cookie);
    const requestId = res.headers['x-request-id'] as string;
    expect(await t.prisma.audit_events.count({ where: { request_id: requestId } })).toBe(0);
  });
});

// add-leave-types task 1.2 — spec "The leave-type module has four permission codes" (Part 2 §12 ·
// D-ROLE-09 · design D3): U Kyaw Zin's list includes the four codes at company scope, whatever other
// codes the changes merged before or after add to it; Ma Hnin and Ko Aung hold none.
describe('add-leave-types · leave · The leave-type module has four permission codes', () => {
  const leaveTypeGrants = (grants: { code: string }[]) =>
    grants.filter((grant) => grant.code.startsWith('leave_type.'));

  it('Scenario: The Admin holds the four codes', async () => {
    const res = await me((await t.signIn('E001')).cookie);
    expect(res.status).toBe(200);
    expect(leaveTypeGrants(res.body.grants as { code: string }[])).toStrictEqual(
      ['leave_type.create', 'leave_type.delete', 'leave_type.update', 'leave_type.view'].map(
        (code) => ({ code, scope_type: 1, branch_ids: [] }),
      ),
    );
  });

  it('Scenario: The Manager and the Barber hold none', async () => {
    for (const person of ['E002', 'E004'] as const) {
      const res = await me((await t.signIn(person)).cookie);
      expect(res.status).toBe(200);
      expect(leaveTypeGrants(res.body.grants as { code: string }[])).toStrictEqual([]);
    }
  });
});

describe('add-foundation-auth-access · access · A user sets their own interface language on their account', () => {
  it('Scenarios: follows the user to another device · back to the system default · nothing audited', async () => {
    const phone = await t.signIn('E004');
    const laptop = await t.signIn('E004');
    const minBefore = (await t.prisma.users.findUniqueOrThrow({ where: { id: U.E005 } }))
      .ui_language;
    const res = await t.http.patch(ME).set('Cookie', phone.cookie).send({ ui_language: 2 });
    expect(res.status).toBe(200);
    expect(res.body.user.ui_language).toBe(2);
    expect((await me(laptop.cookie)).body.user.ui_language).toBe(2);
    expect(
      await t.prisma.audit_events.count({
        where: { request_id: res.headers['x-request-id'] as string },
      }),
    ).toBe(0);
    expect((await t.prisma.users.findUniqueOrThrow({ where: { id: U.E005 } })).ui_language).toBe(
      minBefore,
    );

    const back = await t.http.patch(ME).set('Cookie', phone.cookie).send({ ui_language: null });
    expect(back.body.user.ui_language).toBeNull();
    expect(back.body.system.default_language).toBe(1);
    expect(
      (await t.prisma.users.findUniqueOrThrow({ where: { id: U.E004 } })).ui_language,
    ).toBeNull();
  });

  it('Scenario: Unknown language value', async () => {
    const res = await t.http
      .patch(ME)
      .set('Cookie', (await t.signIn('E004')).cookie)
      .send({ ui_language: 3 });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: 'validation', errors: [{ field: 'ui_language' }] });
  });
});

describe('task 4.14 — the group 4 scenarios on the real endpoints', () => {
  it('GET /v1/me: no cookie, unknown token, a revoked session', async () => {
    expect((await t.http.get(ME)).body).toMatchObject({ code: 'unauthenticated' });
    expect(
      (await me('point_session=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA')).body,
    ).toMatchObject({ code: 'unauthenticated' });
    const min = await t.signIn('E005');
    await t.prisma.user_sessions.update({
      where: { id: min.sessionId },
      data: { revoked_at: mmt('2026-10-05T10:00:00'), revoke_reason: 3 },
    });
    expect((await me(min.cookie)).body).toMatchObject({ code: 'session_revoked', reason: 3 });
  });

  it('GET /v1/me re-issues the cookie at 30 days', async () => {
    t.clock?.set(mmt('2026-09-05T10:00:00'));
    const aung = await t.signIn('E004');
    t.clock?.set(mmt('2026-10-05T10:00:00'));
    const res = await me(aung.cookie);
    expect(res.headers['set-cookie']).toStrictEqual([
      `${aung.cookie}; Max-Age=34560000; Path=/; HttpOnly; Secure; SameSite=Lax`,
    ]);
    t.clock?.set(mmt('2026-10-05T10:42:00'));
  });

  it('PATCH /v1/me: the CSRF scenarios', async () => {
    const aung = await t.signIn('E004');
    const patch = () => t.raw.patch(ME).set('Cookie', aung.cookie);
    // Each request is built when it is sent: supertest closes its server after each one.
    const refused = [
      () => patch().set('Origin', 'https://app.point.test'),
      () =>
        patch().set('X-Requested-With', 'XMLHttpRequest').set('Origin', 'https://app.point.test'),
      () => patch().set('X-Requested-With', 'point-app').set('Origin', 'https://point.test'),
      () => patch().set('X-Requested-With', 'point-app'),
    ];
    for (const request of refused) {
      const res = await request().send({ ui_language: 2 });
      expect(res.status).toBe(403);
      expect(res.body).toMatchObject({ code: 'csrf' });
    }
    expect(
      (await t.prisma.users.findUniqueOrThrow({ where: { id: U.E004 } })).ui_language,
    ).toBeNull();
    const ok = await patch()
      .set('X-Requested-With', 'point-app')
      .set('Referer', 'https://app.point.test/')
      .send({ ui_language: 2 });
    expect(ok.status).toBe(200);
    expect((await t.prisma.users.findUniqueOrThrow({ where: { id: U.E004 } })).ui_language).toBe(2);
    expect((await t.raw.get(ME).set('Cookie', aung.cookie)).status).toBe(200);
  });
});
