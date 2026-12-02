import { z } from 'zod';

// The no-amount and no-text rules of the realtime catalogue (API-RT-02 · ADR-008 action item 6 ·
// CG-OBS-03): an event carries ids and status only. `moneyMember` was created by add-receivables
// task 1.5; the schema checks and the payload walk are add-realtime-gateway task 1.3.

/** `amount`, `*_amount`, `price`, `*_price`, `balance`, `*_balance`, `tendered` and `change`. */
const MONEY_NAME = /(?:^|_)(?:amount|price|balance|tendered|change)$/;

/**
 * True for a **numeric** member whose name is money. A count (`total_rows`, `total`) and a string member
 * (`receipt_number`, `change: 'lines'`) are not money.
 */
export function moneyMember(name: string, value: unknown): boolean {
  return typeof value === 'number' && MONEY_NAME.test(name);
}

/** A receipt number of the sale series, `B3-2026-OCT-00001` (D-PAY-06 · `formatReceiptNumber`). */
export const RECEIPT_NUMBER_PATTERN = /^[A-Z0-9]{1,10}-\d{4}-[A-Z]{3}-\d{5,}$/;

/**
 * The name the server generates for an export file, `point-<key>-<from>_<to>.<ext>` (Part 8 §1); the one
 * free-looking string a catalogue member may hold (`export.ready.file_name`, Part 8 §15).
 */
export const GENERATED_FILE_NAME_PATTERN =
  /^point-[a-z0-9._-]+-\d{4}-\d{2}-\d{2}_\d{4}-\d{2}-\d{2}\.[a-z0-9]{2,5}$/;

/**
 * The code of a notification type (`booking.new` of definitions/notifications.json) — a catalogue key, never
 * text (add-notifications-inbox design D11); the one member that may declare it is `type_code`.
 */
export const NOTIFICATION_TYPE_CODE_PATTERN = /^[a-z][a-z0-9_]*([.][a-z][a-z0-9_]*)*$/;

/** The member that may declare `NOTIFICATION_TYPE_CODE_PATTERN`. */
const TYPE_CODE_MEMBER = 'type_code';

/** The one member that may declare `GENERATED_FILE_NAME_PATTERN`. */
const FILE_NAME_MEMBER = 'file_name';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * The first money member of a payload at any depth (arrays and nested objects included), or undefined.
 * The bridge refuses an event with one and names the member, never its value.
 */
export function firstMoneyMember(value: unknown): string | undefined {
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = firstMoneyMember(item);
      if (found !== undefined) return found;
    }
    return undefined;
  }
  if (!isRecord(value)) return undefined;
  for (const [name, member] of Object.entries(value)) {
    if (moneyMember(name, member)) return name;
    const found = firstMoneyMember(member);
    if (found !== undefined) return found;
  }
  return undefined;
}

/** A schema's member as one walk step: its dotted path and the schema, wrappers removed. */
interface Leaf {
  readonly path: string;
  readonly schema: z.core.$ZodType;
}

/** Every leaf (non-container) schema of a Zod schema, with the path of its member (`dates.0` for an array element). */
function leavesOf(schema: z.core.$ZodType, path: string): Leaf[] {
  if (schema instanceof z.core.$ZodObject) {
    return Object.entries(schema._zod.def.shape).flatMap(([name, member]) =>
      leavesOf(member, path === '' ? name : `${path}.${name}`),
    );
  }
  if (schema instanceof z.core.$ZodArray) return leavesOf(schema._zod.def.element, path);
  if (
    schema instanceof z.core.$ZodOptional ||
    schema instanceof z.core.$ZodNullable ||
    schema instanceof z.core.$ZodDefault ||
    schema instanceof z.core.$ZodNonOptional ||
    schema instanceof z.core.$ZodReadonly
  ) {
    return leavesOf(schema._zod.def.innerType, path);
  }
  if (schema instanceof z.core.$ZodUnion) {
    return schema._zod.def.options.flatMap((option) => leavesOf(option, path));
  }
  return [{ path, schema }];
}

/** The member's own name — the last step of its path, array positions never named. */
function memberName(path: string): string {
  return path.split('.').pop() ?? path;
}

/**
 * The members a catalogue schema declares as a **number** (a number or a numeric literal) under a money
 * name — the schema test of API-RT-02 fails when this is not empty.
 */
export function moneyMembersOf(schema: z.core.$ZodType): string[] {
  return leavesOf(schema, '')
    .filter(({ path, schema: leaf }) => {
      const numeric =
        leaf instanceof z.core.$ZodNumber ||
        (leaf instanceof z.core.$ZodLiteral &&
          leaf._zod.def.values.some((value) => typeof value === 'number'));
      return numeric && MONEY_NAME.test(memberName(path));
    })
    .map(({ path }) => path);
}

function declaresPattern(schema: z.core.$ZodString, pattern: RegExp): boolean {
  return (
    schema._zod.def.checks?.some(
      (check) =>
        check instanceof z.core.$ZodCheckRegex && check._zod.def.pattern.source === pattern.source,
    ) === true
  );
}

/** A string schema is closed when it is an id, a date or an instant, or the receipt-number pattern. */
function closedString(path: string, schema: z.core.$ZodString): boolean {
  const format = schema instanceof z.core.$ZodStringFormat ? schema._zod.def.format : undefined;
  if (format === 'uuid' || format === 'date' || format === 'datetime') return true;
  if (declaresPattern(schema, RECEIPT_NUMBER_PATTERN)) return true;
  if (
    memberName(path) === TYPE_CODE_MEMBER &&
    declaresPattern(schema, NOTIFICATION_TYPE_CODE_PATTERN)
  ) {
    return true;
  }
  return (
    memberName(path) === FILE_NAME_MEMBER && declaresPattern(schema, GENERATED_FILE_NAME_PATTERN)
  );
}

/**
 * The members of a catalogue schema that are open text: a bare `z.string()` (also as an array element or
 * in a nested object), a free `z.string().regex(…)` or any schema kind this walk does not know. An id
 * (UUID), a date, an instant, the receipt-number pattern, `z.enum` and `z.literal` are closed; so is
 * `file_name` declared with the generated-file-name pattern — the one exception (Part 8 §15).
 */
export function openStringMembers(schema: z.core.$ZodType): string[] {
  const open = leavesOf(schema, '')
    .filter(({ path, schema: leaf }) => {
      if (leaf instanceof z.core.$ZodString) return !closedString(path, leaf);
      const known =
        leaf instanceof z.core.$ZodEnum ||
        leaf instanceof z.core.$ZodLiteral ||
        leaf instanceof z.core.$ZodBoolean ||
        leaf instanceof z.core.$ZodNumber ||
        leaf instanceof z.core.$ZodNull;
      return !known;
    })
    .map(({ path }) => path);
  return [...new Set(open)];
}

/** True when every string member of the schema is closed (see `openStringMembers`). */
export function stringMembersAreClosed(schema: z.core.$ZodType): boolean {
  return openStringMembers(schema).length === 0;
}
