import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import {
  GENERATED_FILE_NAME_PATTERN,
  NOTIFICATION_TYPE_CODE_PATTERN,
  RECEIPT_NUMBER_PATTERN,
  firstMoneyMember,
  moneyMember,
  moneyMembersOf,
  openStringMembers,
  stringMembersAreClosed,
} from './guards.js';

// add-receivables task 1.5 — the `moneyMember` guard of add-realtime-gateway task 1.3 (API-RT-02: no
// event carries an amount), created here because this part is the first on main that needs it. It
// looks at numeric members only.

describe('moneyMember (API-RT-02 · ADR-008 action item 6)', () => {
  it.each(['amount', 'total_amount', 'paid_amount', 'balance_amount', 'price', 'unit_price'])(
    'a number named %s is money',
    (name) => {
      expect(moneyMember(name, 1)).toBe(true);
    },
  );

  it.each(['balance', 'tendered', 'change'])('a number named %s is money', (name) => {
    expect(moneyMember(name, 1)).toBe(true);
  });

  it.each(['total_rows', 'total', 'count', 'status'])('a number named %s is a count', (name) => {
    expect(moneyMember(name, 3)).toBe(false);
  });

  it('a string member is never money: receipt_number, change_kind, change: "lines"', () => {
    expect(moneyMember('receipt_number', 'R-0001')).toBe(false);
    expect(moneyMember('change_kind', 'lines')).toBe(false);
    expect(moneyMember('change', 'lines')).toBe(false);
  });
});

// add-realtime-gateway task 1.3 — the schema test of API-RT-02 (no amount, no free text), the scenarios
// "A catalogue schema with an amount", "A name in a schema", "A string inside an array", "The generated
// file name of `export.ready`", "A line count named `total`" and the payload walk of the bridge.
const RECEIPT = z.string().regex(RECEIPT_NUMBER_PATTERN);

describe('moneyMembersOf (the schema test)', () => {
  it('fails a schema that declares total_amount: z.number()', () => {
    const schema = z.strictObject({ sale_id: z.uuid(), total_amount: z.number() });
    expect(moneyMembersOf(schema)).toStrictEqual(['total_amount']);
  });

  it('finds a money member inside an array element, an object and a wrapper', () => {
    const schema = z.strictObject({
      lines: z.array(z.strictObject({ unit_price: z.int() })),
      tail: z.strictObject({ paid_amount: z.number().nullable() }).optional(),
    });
    expect(moneyMembersOf(schema)).toStrictEqual(['lines.unit_price', 'tail.paid_amount']);
  });

  it('lets a count and a closed list through: total, total_rows, change: enum', () => {
    const schema = z.strictObject({
      count_id: z.uuid(),
      counted: z.int(),
      total: z.int(),
      total_rows: z.int(),
      change: z.enum(['lines', 'payments']),
    });
    expect(moneyMembersOf(schema)).toStrictEqual([]);
  });

  it('refuses a numeric change member', () => {
    expect(moneyMembersOf(z.strictObject({ change: z.number() }))).toStrictEqual(['change']);
  });
});

describe('firstMoneyMember (the payload at publish)', () => {
  it('names a money member at any depth and never returns a value', () => {
    expect(firstMoneyMember({ sale_id: 'x', paid_amount: 10000 })).toBe('paid_amount');
    expect(firstMoneyMember({ lines: [{ unit_price: 1 }] })).toBe('unit_price');
    expect(firstMoneyMember({ nested: { balance: 5 } })).toBe('balance');
  });

  it('passes a count, a closed string and an empty payload', () => {
    expect(firstMoneyMember({ total_rows: 12, change: 'payments', total: 24 })).toBeUndefined();
    expect(firstMoneyMember({})).toBeUndefined();
    expect(firstMoneyMember(null)).toBeUndefined();
  });

  it('refuses the number change: 500', () => {
    expect(firstMoneyMember({ change: 500 })).toBe('change');
  });
});

describe('stringMembersAreClosed (the schema test)', () => {
  it('passes a UUID, a date, an instant, a receipt number, an enum and a literal', () => {
    const schema = z.strictObject({
      id: z.uuid(),
      business_date: z.iso.date(),
      at: z.iso.datetime({ offset: true }),
      receipt_number: RECEIPT,
      reason: z.enum(['a', 'b']),
      kind: z.literal('x'),
      status: z.literal([1, 2]),
      flag: z.boolean(),
    });
    expect(stringMembersAreClosed(schema)).toBe(true);
  });

  it('fails a name in a schema: customer_name: z.string()', () => {
    const schema = z.strictObject({ booking_id: z.uuid(), customer_name: z.string() });
    expect(openStringMembers(schema)).toStrictEqual(['customer_name']);
    expect(stringMembersAreClosed(schema)).toBe(false);
  });

  it('fails a string inside an array, passes an array of UUIDs and of dates', () => {
    expect(stringMembersAreClosed(z.strictObject({ employee_ids: z.array(z.string()) }))).toBe(
      false,
    );
    expect(
      stringMembersAreClosed(
        z.strictObject({
          employee_ids: z.array(z.uuid()),
          dates: z.array(z.iso.date()),
        }),
      ),
    ).toBe(true);
  });

  it('descends into nested objects and wrappers', () => {
    const schema = z.strictObject({ outer: z.strictObject({ note: z.string().nullable() }) });
    expect(openStringMembers(schema)).toStrictEqual(['outer.note']);
    expect(
      openStringMembers(z.strictObject({ id: z.union([z.uuid(), z.string().min(1)]).optional() })),
    ).toStrictEqual(['id']);
  });

  it('passes file_name only with the generated-file-name pattern', () => {
    const generated = z.strictObject({
      export_id: z.uuid(),
      file_name: z.string().regex(GENERATED_FILE_NAME_PATTERN),
    });
    expect(stringMembersAreClosed(generated)).toBe(true);
    expect(stringMembersAreClosed(z.strictObject({ file_name: z.string() }))).toBe(false);
    // The exception is for that one member: another member with the same pattern is still open text.
    expect(
      openStringMembers(z.strictObject({ title: z.string().regex(GENERATED_FILE_NAME_PATTERN) })),
    ).toStrictEqual(['title']);
  });

  it('treats a free regex and a schema kind it does not know as open', () => {
    expect(openStringMembers(z.strictObject({ code: z.string().regex(/^[a-z]+$/) }))).toStrictEqual(
      ['code'],
    );
    expect(openStringMembers(z.strictObject({ any: z.unknown() }))).toStrictEqual(['any']);
  });

  it('knows the patterns: B3-2026-OCT-00001 and point-<key>-<from>_<to>.<ext>', () => {
    expect(RECEIPT_NUMBER_PATTERN.test('B3-2026-OCT-00001')).toBe(true);
    expect(RECEIPT_NUMBER_PATTERN.test('Ma Hnin')).toBe(false);
    expect(GENERATED_FILE_NAME_PATTERN.test('point-sales-2026-10-01_2026-10-05.csv')).toBe(true);
    expect(GENERATED_FILE_NAME_PATTERN.test('salary list.xlsx')).toBe(false);
  });
});

describe('type_code of the notification events (add-notifications-inbox design D11)', () => {
  it('passes type_code only with the notification type-code pattern', () => {
    const coded = z.strictObject({ type_code: z.string().regex(NOTIFICATION_TYPE_CODE_PATTERN) });
    expect(stringMembersAreClosed(coded)).toBe(true);
    expect(stringMembersAreClosed(z.strictObject({ type_code: z.string() }))).toBe(false);
    expect(
      openStringMembers(
        z.strictObject({ title: z.string().regex(NOTIFICATION_TYPE_CODE_PATTERN) }),
      ),
    ).toStrictEqual(['title']);
    expect(NOTIFICATION_TYPE_CODE_PATTERN.test('booking.new')).toBe(true);
    expect(NOTIFICATION_TYPE_CODE_PATTERN.test('Ma Hnin')).toBe(false);
  });
});
