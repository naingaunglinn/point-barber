import { describe, expect, it } from 'vitest';

import { WarningCode } from '../constants/error-codes.js';
import { quoteRequestSchema } from './catalog.js';
import { customerLookupQuerySchema } from './customers.js';
import {
  collectorSchema,
  completeRequestSchema,
  finishRequestSchema,
  myVisitsQuerySchema,
  paymentCollectorChangeSchema,
  paymentCreateSchema,
  priceWarningParamsSchema,
  reasonBodySchema,
  receiptQuerySchema,
  saleItemCreateSchema,
  saleItemUpdateSchema,
  startVisitRequestSchema,
  visitListItemSchema,
  visitListPageSchema,
  visitListQuerySchema,
  warningSchema,
} from './sales.js';

// add-walkin-visit-checkout task 2.6 — the request schemas hold only the members of design D12; an
// unknown member is stripped, never refused, so a client-sent price or total has no effect
// (API-DATA-02 · CG-API-03).
const B3 = '3f9a2c1e-5b7d-4e8f-9a0b-1c2d3e4f5a6b';
const HAIRCUT = '7c8d9e0f-1a2b-4c3d-8e4f-5a6b7c8d9e0f';
const CASH = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';

describe('request schemas strip what this change does not build', () => {
  it('START keeps branch_id, items, the performer and the location; drops booking and price', () => {
    expect(
      startVisitRequestSchema.parse({
        branch_id: B3,
        items: [{ service_id: HAIRCUT, unit_price_amount: 1 }],
        performed_by_employee_id: CASH,
        booking_id: CASH,
        location_type: 2,
      }),
    ).toStrictEqual({
      branch_id: B3,
      items: [{ service_id: HAIRCUT }],
      performed_by_employee_id: CASH,
      location_type: 2,
    });
  });

  it('a line keeps line_type 1, the service and its variant; a sent price or quantity is dropped', () => {
    expect(
      saleItemCreateSchema.parse({
        line_type: 1,
        service_id: HAIRCUT,
        unit_price_amount: 1,
        service_variant_id: CASH,
        quantity: 3,
      }),
    ).toStrictEqual({ line_type: 1, service_id: HAIRCUT, service_variant_id: CASH });
  });

  it('add-option-services task 1.3 — the variant is optional and may be null; a non-UUID is refused', () => {
    expect(saleItemCreateSchema.parse({ line_type: 1, service_id: HAIRCUT })).toStrictEqual({
      line_type: 1,
      service_id: HAIRCUT,
    });
    expect(
      saleItemCreateSchema.parse({ line_type: 1, service_id: HAIRCUT, service_variant_id: null }),
    ).toStrictEqual({ line_type: 1, service_id: HAIRCUT, service_variant_id: null });
    expect(
      saleItemCreateSchema.safeParse({ line_type: 1, service_id: HAIRCUT, service_variant_id: 'x' })
        .success,
    ).toBe(false);
  });

  it('add-option-services task 1.3 — the option change holds service_variant_id, one member per request', () => {
    expect(saleItemUpdateSchema.parse({ service_variant_id: CASH, reason: 'x' })).toStrictEqual({
      service_variant_id: CASH,
    });
    expect(saleItemUpdateSchema.parse({ service_variant_id: null })).toStrictEqual({
      service_variant_id: null,
    });
    expect(saleItemUpdateSchema.safeParse({}).success).toBe(false);
    expect(saleItemUpdateSchema.safeParse({ service_variant_id: CASH, quantity: 2 }).success).toBe(
      false,
    );
    expect(saleItemUpdateSchema.safeParse({ service_variant_id: 'x' }).success).toBe(false);
  });

  it('a PRODUCT line (2) is not a member value of this change', () => {
    expect(saleItemCreateSchema.safeParse({ line_type: 2, service_id: HAIRCUT }).success).toBe(
      false,
    );
  });

  it('a payment drops any unknown member', () => {
    expect(
      paymentCreateSchema.parse({ payment_method_id: CASH, amount: 10_000, total_amount: 1 }),
    ).toStrictEqual({ payment_method_id: CASH, amount: 10_000 });
  });

  it('FINISH drops a client total and an unknown customer member', () => {
    expect(
      finishRequestSchema.parse({
        expected_total_amount: 10_000,
        total_amount: 1,
        customer: { phone: '09 7712 3456', name: 'Ma Su', email: 'x' },
      }),
    ).toStrictEqual({
      expected_total_amount: 10_000,
      customer: { phone: '09 7712 3456', name: 'Ma Su' },
    });
  });
});

describe('amounts are whole MMK (D-PLT-04)', () => {
  it.each([1, 10_000, Number.MAX_SAFE_INTEGER])('payment amount %d is accepted', (amount) => {
    expect(paymentCreateSchema.safeParse({ payment_method_id: CASH, amount }).success).toBe(true);
  });

  it.each([0, -1, 1.5, '10000', Number.MAX_SAFE_INTEGER + 1])(
    'payment amount %s is refused',
    (amount) => {
      expect(paymentCreateSchema.safeParse({ payment_method_id: CASH, amount }).success).toBe(
        false,
      );
    },
  );

  it('expected_total_amount may be 0 and not negative or fractional', () => {
    expect(finishRequestSchema.safeParse({ expected_total_amount: 0 }).success).toBe(true);
    expect(finishRequestSchema.safeParse({ expected_total_amount: -1 }).success).toBe(false);
    expect(finishRequestSchema.safeParse({ expected_total_amount: 0.5 }).success).toBe(false);
  });
});

describe('reasons are at most 1,000 characters (API-DATA-11)', () => {
  it('1,000 characters are accepted and 1,001 refused with too_big', () => {
    expect(reasonBodySchema.safeParse({ reason: 'က'.repeat(1000) }).success).toBe(true);
    const result = reasonBodySchema.safeParse({ reason: 'က'.repeat(1001) });
    expect(result.error?.issues.map((issue) => [issue.path, issue.code])).toStrictEqual([
      [['reason'], 'too_big'],
    ]);
  });

  it('the same bound holds for added_reason and override_reason', () => {
    const long = 'x'.repeat(1001);
    expect(
      saleItemCreateSchema.safeParse({ line_type: 1, service_id: HAIRCUT, added_reason: long })
        .success,
    ).toBe(false);
    expect(
      finishRequestSchema.safeParse({ expected_total_amount: 0, override_reason: long }).success,
    ).toBe(false);
  });

  it('a blank or missing reason passes the schema; the service answers reason_required', () => {
    expect(reasonBodySchema.parse({ reason: '   ' })).toStrictEqual({ reason: '   ' });
    expect(reasonBodySchema.parse({})).toStrictEqual({});
  });
});

describe('quote request (P2.PRC.06)', () => {
  const item = { service_id: HAIRCUT };
  const body = { branch_id: B3, location_type: 1, date: '2026-10-05', items: [item] };

  it('takes 1 to 20 items with their variant key', () => {
    expect(
      quoteRequestSchema.parse({ ...body, items: [{ ...item, service_variant_id: null }] }),
    ).toStrictEqual({ ...body, items: [{ ...item, service_variant_id: null }] });
    expect(quoteRequestSchema.safeParse({ ...body, items: Array(20).fill(item) }).success).toBe(
      true,
    );
    expect(quoteRequestSchema.safeParse({ ...body, items: [] }).success).toBe(false);
    expect(quoteRequestSchema.safeParse({ ...body, items: Array(21).fill(item) }).success).toBe(
      false,
    );
  });

  it('takes the locations 1 BRANCH and 2 HOME only, and a calendar date', () => {
    expect(quoteRequestSchema.safeParse({ ...body, location_type: 2 }).success).toBe(true);
    expect(quoteRequestSchema.safeParse({ ...body, location_type: 3 }).success).toBe(false);
    expect(quoteRequestSchema.safeParse({ ...body, date: '05/10/2026' }).success).toBe(false);
  });
});

describe('query schemas of the walk-in reads', () => {
  it('my visits: status repeatable or single, a business date, nothing = the default', () => {
    expect(myVisitsQuerySchema.parse({ status: ['1', '2'] })).toStrictEqual({ status: [1, 2] });
    expect(myVisitsQuerySchema.parse({ status: '3', date: '2026-10-05' })).toStrictEqual({
      status: [3],
      date: '2026-10-05',
    });
    expect(myVisitsQuerySchema.parse({})).toStrictEqual({});
    expect(myVisitsQuerySchema.safeParse({ status: '4' }).success).toBe(false);
    expect(myVisitsQuerySchema.safeParse({ date: '05/10/2026' }).success).toBe(false);
  });

  it('receipt: format json by default, pdf or png; width 58 or 80 only', () => {
    expect(receiptQuerySchema.parse({})).toStrictEqual({ format: 'json' });
    expect(receiptQuerySchema.parse({ format: 'pdf', width: '80' })).toStrictEqual({
      format: 'pdf',
      width: 80,
    });
    expect(receiptQuerySchema.safeParse({ format: 'html' }).success).toBe(false);
    expect(receiptQuerySchema.safeParse({ width: '70' }).success).toBe(false);
  });

  it('customer lookup: the phone as typed is required', () => {
    expect(customerLookupQuerySchema.parse({ phone: '09 7712 3456' })).toStrictEqual({
      phone: '09 7712 3456',
    });
    expect(customerLookupQuerySchema.safeParse({}).success).toBe(false);
  });
});

describe('query and body edges (review of #20)', () => {
  it('`?status=` and a blank are a 400, never status 0', () => {
    expect(myVisitsQuerySchema.safeParse({ status: '' }).success).toBe(false);
    expect(myVisitsQuerySchema.safeParse({ status: ' ' }).success).toBe(false);
    expect(myVisitsQuerySchema.parse({ status: ['1', '2'] }).status).toStrictEqual([1, 2]);
    expect(myVisitsQuerySchema.parse({}).status).toBeUndefined();
  });

  it('a reference is trimmed before its length is checked', () => {
    const reference = `${'K'.repeat(100)} `;
    const parsed = paymentCreateSchema.parse({
      payment_method_id: '0199a3f2-0000-7000-800a-000000000001',
      amount: 8_000,
      external_reference: reference,
    });
    expect(parsed.external_reference).toBe('K'.repeat(100));
  });
});

// add-late-entry task 1.4 — the late-entry members of the Part 4 OpenAPI schemas `LateEntry`,
// `CompleteRequest`, `PaymentCreate.received_at` and `FinishRequest.finished_at` (design D1 · P4.VIS.03
// · P4.VIS.05 · P4.PAY.02 · P4.SAL.10). Whether a time is required depends on the stored visit, so a
// missing one passes here and the service answers 400.
describe('late-entry members (add-late-entry)', () => {
  const lateEntry = { reason: 1, started_at: '2026-10-04T15:00:00+06:30' };

  it('START keeps late_entry with its reason, note and start time', () => {
    expect(
      startVisitRequestSchema.parse({
        branch_id: B3,
        late_entry: { ...lateEntry, reason: 9, note: 'Paper slip', extra: 1 },
      }),
    ).toStrictEqual({
      branch_id: B3,
      late_entry: { reason: 9, note: 'Paper slip', started_at: '2026-10-04T15:00:00+06:30' },
    });
    expect(startVisitRequestSchema.parse({ branch_id: B3, late_entry: null })).toStrictEqual({
      branch_id: B3,
      late_entry: null,
    });
  });

  it.each([1, 2, 3, 4, 9])('reason %d is accepted', (reason) => {
    expect(
      startVisitRequestSchema.safeParse({ branch_id: B3, late_entry: { ...lateEntry, reason } })
        .success,
    ).toBe(true);
  });

  it.each([0, 5, 8, 10, '1'])('reason %s is refused', (reason) => {
    expect(
      startVisitRequestSchema.safeParse({ branch_id: B3, late_entry: { ...lateEntry, reason } })
        .success,
    ).toBe(false);
  });

  it('the note holds 1,000 characters and refuses 1,001 with too_big', () => {
    const parse = (note: string) =>
      startVisitRequestSchema.safeParse({ branch_id: B3, late_entry: { ...lateEntry, note } });
    expect(parse('က'.repeat(1000)).success).toBe(true);
    expect(parse('က'.repeat(1001)).error?.issues.map((i) => [i.path, i.code])).toStrictEqual([
      [['late_entry', 'note'], 'too_big'],
    ]);
  });

  it("a blank note passes the schema; OTHER without a note is the service's reason_required", () => {
    expect(
      startVisitRequestSchema.parse({
        branch_id: B3,
        late_entry: { ...lateEntry, reason: 9, note: '  ' },
      }).late_entry?.note,
    ).toBe('  ');
  });

  it('started_at is required inside late_entry, named by its path', () => {
    const result = startVisitRequestSchema.safeParse({ branch_id: B3, late_entry: { reason: 1 } });
    expect(result.error?.issues.map((issue) => issue.path)).toStrictEqual([
      ['late_entry', 'started_at'],
    ]);
  });

  it.each([
    ['2026-10-04T08:30:00+00:00', '2026-10-04T15:00:00+06:30'],
    ['2026-10-04T08:30:00Z', '2026-10-04T15:00:00+06:30'],
    ['2026-10-04T17:00:00+08:00', '2026-10-04T15:30:00+06:30'],
  ])('a time of any offset is normalised: %s → %s (API-DATA-03)', (sent, stored) => {
    expect(
      startVisitRequestSchema.parse({
        branch_id: B3,
        late_entry: { ...lateEntry, started_at: sent },
      }).late_entry?.started_at,
    ).toBe(stored);
    expect(completeRequestSchema.parse({ completed_at: sent })).toStrictEqual({
      completed_at: stored,
    });
    expect(
      paymentCreateSchema.parse({ payment_method_id: CASH, amount: 1, received_at: sent })
        .received_at,
    ).toBe(stored);
    expect(
      finishRequestSchema.parse({ expected_total_amount: 0, finished_at: sent }).finished_at,
    ).toBe(stored);
  });

  it.each([
    '2026-10-04',
    '2026-10-04T15:00:00',
    // RFC 3339 date-time needs the seconds.
    '2026-10-04T15:00+06:30',
    '04/Oct/2026 3:00 PM',
    1_728_032_400_000,
  ])('a time without an offset, or not a time, is refused: %s', (sent) => {
    expect(completeRequestSchema.safeParse({ completed_at: sent }).success).toBe(false);
    expect(
      startVisitRequestSchema.safeParse({
        branch_id: B3,
        late_entry: { ...lateEntry, started_at: sent },
      }).success,
    ).toBe(false);
  });

  it('the three later times are optional and nullable', () => {
    expect(completeRequestSchema.parse({})).toStrictEqual({});
    expect(completeRequestSchema.parse({ completed_at: null })).toStrictEqual({
      completed_at: null,
    });
    expect(
      paymentCreateSchema.parse({ payment_method_id: CASH, amount: 1, received_at: null }),
    ).toStrictEqual({ payment_method_id: CASH, amount: 1, received_at: null });
    expect(
      finishRequestSchema.parse({ expected_total_amount: 0, finished_at: null }),
    ).toStrictEqual({ expected_total_amount: 0, finished_at: null });
  });
});

// add-payment-collector-picker task 1.2 — P4.SAL.14 · P4.PAY.04 · API-ERR-03.
describe('the collector schemas', () => {
  const item = { employee_id: CASH, display_name: 'Ko Min', clocked_in: true, is_default: false };

  it('a collector is strict: an unknown member is refused, a missing one too', () => {
    expect(collectorSchema.safeParse(item).success).toBe(true);
    expect(collectorSchema.safeParse({ ...item, phone: '09' }).success).toBe(false);
    expect(collectorSchema.safeParse({ ...item, is_default: undefined }).success).toBe(false);
  });

  it('the change needs a UUID: {} is invalid_type, a non-UUID is invalid_format', () => {
    const missing = paymentCollectorChangeSchema.safeParse({});
    expect(missing.error?.issues[0]).toMatchObject({
      code: 'invalid_type',
      path: ['collected_by_employee_id'],
    });
    const wrong = paymentCollectorChangeSchema.safeParse({ collected_by_employee_id: 'Ko Min' });
    expect(wrong.error?.issues[0]).toMatchObject({
      code: 'invalid_format',
      path: ['collected_by_employee_id'],
    });
    expect(
      paymentCollectorChangeSchema.parse({ collected_by_employee_id: CASH, x: 1 }),
    ).toStrictEqual({
      collected_by_employee_id: CASH,
    });
  });
});

// The one shared Warning (owner, 26/Nov/2026, #40 comment 7181866383 item 4): Part 1's `items` too.
describe('warningSchema', () => {
  it('carries its code, params and items, and nothing else', () => {
    const warning = {
      code: 'future_bookings',
      params: { count: 4 },
      items: [
        { id: '0199a3f2-0000-7000-8001-000000000b01', starts_at: '2026-10-06T10:00:00+06:30' },
      ],
    };
    expect(warningSchema.parse(warning)).toEqual(warning);
    expect(warningSchema.parse({ code: 'not_eligible' })).toEqual({ code: 'not_eligible' });
    expect(warningSchema.safeParse({ code: 'x', extra: 1 }).success).toBe(false);
  });
});

// add-proxy-recording task 1.2 — the two START members (design D1 · P4.VIS.03 · API-ERR-03). The
// cross-field rules need the caller, so the service checks them; here only the shapes.
describe('proxy members of START (add-proxy-recording)', () => {
  const KO_AUNG = '0199a3f2-0000-7000-8000-0000000000e4';

  it('keeps performed_by_employee_id and proxy_reason', () => {
    expect(
      startVisitRequestSchema.parse({
        branch_id: B3,
        performed_by_employee_id: KO_AUNG,
        proxy_reason: 1,
      }),
    ).toStrictEqual({ branch_id: B3, performed_by_employee_id: KO_AUNG, proxy_reason: 1 });
  });

  it.each([1, 2, null])('proxy_reason %s is accepted', (reason) => {
    expect(startVisitRequestSchema.safeParse({ branch_id: B3, proxy_reason: reason }).success).toBe(
      true,
    );
  });

  it('both members may be missing or null', () => {
    expect(startVisitRequestSchema.parse({ branch_id: B3 })).toStrictEqual({ branch_id: B3 });
    expect(
      startVisitRequestSchema.parse({
        branch_id: B3,
        performed_by_employee_id: null,
        proxy_reason: null,
      }),
    ).toStrictEqual({ branch_id: B3, performed_by_employee_id: null, proxy_reason: null });
  });

  it.each([3, 0, '1'])('proxy_reason %s is refused with invalid_union', (reason) => {
    const result = startVisitRequestSchema.safeParse({ branch_id: B3, proxy_reason: reason });
    expect(result.error?.issues.map((issue) => [issue.path, issue.code])).toStrictEqual([
      [['proxy_reason'], 'invalid_union'],
    ]);
  });

  it('performed_by_employee_id must be a UUID', () => {
    const result = startVisitRequestSchema.safeParse({
      branch_id: B3,
      performed_by_employee_id: 'ko-aung',
    });
    expect(result.error?.issues.map((issue) => issue.path)).toStrictEqual([
      ['performed_by_employee_id'],
    ]);
  });
});

// add-booking-visit-start task 1.3 — the params of the two price warnings (P4-RULE-05 · API-DATA-10).
describe('priceWarningParamsSchema', () => {
  const line = '0199a3f2-1111-7000-8000-000000000001';

  it('names the two warning codes', () => {
    expect([WarningCode.BOOKED_PRICE_KEPT, WarningCode.PERFORMER_PRICE_LOWER]).toStrictEqual([
      'booked_price_kept',
      'performer_price_lower',
    ]);
  });

  it('takes a whole performer amount and a null one', () => {
    for (const amount of [8000, null]) {
      const params = { sale_item_id: line, booked_amount: 10_000, performer_amount: amount };
      expect(priceWarningParamsSchema.parse(params)).toStrictEqual(params);
    }
  });

  it('refuses a string amount, a missing line id and a fraction', () => {
    const base = { sale_item_id: line, booked_amount: 10_000, performer_amount: 8000 };
    expect(priceWarningParamsSchema.safeParse({ ...base, performer_amount: '8000' }).success).toBe(
      false,
    );
    expect(priceWarningParamsSchema.safeParse({ ...base, booked_amount: 1.5 }).success).toBe(false);
    const { sale_item_id: _line, ...missing } = base;
    expect(priceWarningParamsSchema.safeParse(missing).success).toBe(false);
  });
});

// add-visit-manager-override task 1.2 — P4.VIS.01 query and answer (API-ERR-03 · CG-API-03).
describe('visitListQuerySchema', () => {
  const failsOn = (query: Record<string, unknown>): unknown[] =>
    (visitListQuerySchema.safeParse(query).error?.issues ?? []).map((issue) => issue.path[0]);
  const ID = '0199a3f2-7c1e-7b3a-9d4e-0000000000b1';

  it('nothing sent: limit 25 and the newest-first sort, no filter', () => {
    expect(visitListQuerySchema.parse({})).toStrictEqual({ limit: 25, sort: '-started_at' });
  });

  it('limit 1 and 100 pass; 0, 101 and "x" fail on limit', () => {
    expect(visitListQuerySchema.parse({ limit: '1' }).limit).toBe(1);
    expect(visitListQuerySchema.parse({ limit: '100' }).limit).toBe(100);
    for (const limit of ['0', '101', 'x']) expect(failsOn({ limit })).toStrictEqual(['limit']);
  });

  it('a status or location outside its list, or an id that is not a UUID, names the parameter', () => {
    expect(failsOn({ status: '4' })).toStrictEqual(['status']);
    expect(failsOn({ status: ['1', 'x'] })).toStrictEqual(['status']);
    expect(failsOn({ location_type: '3' })).toStrictEqual(['location_type']);
    expect(failsOn({ performed_by_employee_id: 'abc' })).toStrictEqual([
      'performed_by_employee_id',
    ]);
    expect(failsOn({ branch_id: 'abc' })).toStrictEqual(['branch_id']);
    expect(failsOn({ booking_id: 'abc' })).toStrictEqual(['booking_id']);
  });

  it('status is repeatable and read as codes, status 0 included', () => {
    expect(visitListQuerySchema.parse({ status: ['0', '1'] }).status).toStrictEqual([0, 1]);
    expect(visitListQuerySchema.parse({ status: '3', location_type: '2' })).toMatchObject({
      status: [3],
      location_type: 2,
    });
    expect(visitListQuerySchema.parse({ booking_id: ID }).booking_id).toBe(ID);
  });

  it('a date that is not a calendar date fails on that parameter', () => {
    expect(failsOn({ from: '2026-02-30' })).toStrictEqual(['from']);
    expect(failsOn({ to: '05/10/2026' })).toStrictEqual(['to']);
  });

  it('from after to fails on to; the same day and a lone from pass', () => {
    expect(failsOn({ from: '2026-10-06', to: '2026-10-05' })).toStrictEqual(['to']);
    expect(visitListQuerySchema.safeParse({ from: '2026-10-05', to: '2026-10-05' }).success).toBe(
      true,
    );
    expect(visitListQuerySchema.safeParse({ from: '2026-10-06' }).success).toBe(true);
  });

  it('q of 255 passes and 256 fails; q is trimmed', () => {
    expect(visitListQuerySchema.safeParse({ q: 'a'.repeat(255) }).success).toBe(true);
    expect(failsOn({ q: 'a'.repeat(256) })).toStrictEqual(['q']);
    expect(visitListQuerySchema.parse({ q: '  ma su ' }).q).toBe('ma su');
  });

  it('sort is one of the two; the flags are true or false only', () => {
    expect(visitListQuerySchema.parse({ sort: 'started_at' }).sort).toBe('started_at');
    expect(failsOn({ sort: 'id' })).toStrictEqual(['sort']);
    expect(visitListQuerySchema.parse({ proxy: 'false', awaiting_payment: 'true' })).toMatchObject({
      proxy: false,
      awaiting_payment: true,
    });
    for (const flag of ['proxy', 'is_late_entry', 'awaiting_payment'])
      for (const value of ['1', 'yes', ''])
        expect(failsOn({ [flag]: value }), `${flag}=${value}`).toStrictEqual([flag]);
  });
});

describe('visitListPageSchema', () => {
  const item = {
    id: '0199a3f2-7c1e-7b3a-9d4e-0000000000a1',
    branch_id: '3f9a2c1e-5b7d-4e8f-9a0b-1c2d3e4f5a6b',
    business_date: '2026-10-05',
    status: 2,
    performed_by: { id: '0199a3f2-7c1e-7b3a-9d4e-0000000000a2', display_name: 'Ko Min' },
    started_by: { user_id: '0199a3f2-7c1e-7b3a-9d4e-0000000000a3', display_name: 'Ko Min' },
    booking_id: null,
    customer_name: null,
    services_label_mm: null,
    services_label_en: 'Haircut, Shave',
    started_at: '2026-10-05T09:50:00+06:30',
    completed_at: '2026-10-05T10:20:00+06:30',
    finished_at: null,
    sale_id: '0199a3f2-7c1e-7b3a-9d4e-0000000000a4',
    sale_status: 1,
    total_amount: 11_000,
    receipt_number: null,
    is_late_entry: false,
    proxy_reason: null,
    location_type: 1,
  };

  it('a page of one item with a null cursor', () => {
    expect(
      visitListPageSchema.safeParse({ items: [item], next_cursor: null, total: 1 }).success,
    ).toBe(true);
  });

  it('refuses a payment member and a non-integer total (strict, whole MMK)', () => {
    expect(visitListItemSchema.safeParse({ ...item, payments: [] }).success).toBe(false);
    expect(visitListItemSchema.safeParse({ ...item, total_amount: 10.5 }).success).toBe(false);
    expect(visitListItemSchema.safeParse({ ...item, status: 4 }).success).toBe(false);
  });
});

// add-home-service-visits task 1.3 — the location members of START (design D7 · R1 · P4.VIS.03 · SB3): `location_type` 1 or
// 2, `home_address` at most 1,000 characters after trimming. An empty address at `location_type` 2 is the service's 422
// `home_address_required`, not a schema error. (The `booking_id` refusals of R2 come with the schema member, `add-booking-visit-start`.)
describe('START location members (add-home-service-visits)', () => {
  const parse = (extra: object) => startVisitRequestSchema.safeParse({ branch_id: B3, ...extra });
  const issues = (extra: object) =>
    parse(extra).error?.issues.map((issue) => [issue.path.join('.'), issue.code]);

  it.each([[{}], [{ location_type: 1 }], [{ location_type: 2, home_address: 'No. 7, Test Lane' }]])(
    '%j passes',
    (extra) => {
      expect(parse(extra).success).toBe(true);
    },
  );

  it.each([3, 0, '2', 2.5])('location_type %j is refused on location_type', (value) => {
    expect(issues({ location_type: value })?.map(([field]) => field)).toStrictEqual([
      'location_type',
    ]);
  });

  it('keeps the address trimmed; 1,000 characters pass, 1,001 are too_big on home_address', () => {
    expect(
      startVisitRequestSchema.parse({ branch_id: B3, location_type: 2, home_address: '  No. 7  ' })
        .home_address,
    ).toBe('No. 7');
    expect(parse({ location_type: 2, home_address: 'က'.repeat(1000) }).success).toBe(true);
    expect(issues({ location_type: 2, home_address: `  ${'က'.repeat(1001)}  ` })).toStrictEqual([
      ['home_address', 'too_big'],
    ]);
  });

  it("three spaces pass the schema — the 422 is the service's", () => {
    expect(parse({ location_type: 2, home_address: '   ' }).success).toBe(true);
  });

  it.each([[{ home_address: 'No. 7' }], [{ location_type: 1, home_address: 'No. 7' }]])(
    'a shop request with an address (%j) is custom on home_address',
    (extra) => {
      expect(issues(extra)).toStrictEqual([['home_address', 'custom']]);
    },
  );

  it('null and a missing address pass in a shop request', () => {
    expect(parse({ location_type: 1, home_address: null }).success).toBe(true);
    expect(parse({ home_address: null }).success).toBe(true);
  });
});
