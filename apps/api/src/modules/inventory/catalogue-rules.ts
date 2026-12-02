import { ErrorCode, type FieldError, isZawgyi } from '@point/shared';

import { ProblemException } from '../../common/http/problem.exception.js';

// The rules every Part 6 master write shares, as pure functions — table-tested (CG-TEST-02): what
// "changed" means (API-AUD-01 · P6-RULE-15 · design D9), the stale check (API-IDEM-04 · design D4) and the
// Zawgyi refusal (API-SHAPE-05 · design D10). The categories, products, suppliers and reasons use them.

/**
 * The members of `members` that the write sends with a value other than the stored one, `before` /
 * `after` each (a member not sent is left out); none changed → empty objects.
 */
export function changedMembers<K extends string>(
  stored: Readonly<Record<K, unknown>>,
  write: Readonly<Partial<Record<K, unknown>>>,
  members: readonly K[],
): { readonly before: Record<string, unknown>; readonly after: Record<string, unknown> } {
  const changed = members.filter(
    (member) => write[member] !== undefined && write[member] !== stored[member],
  );
  return {
    before: Object.fromEntries(changed.map((member) => [member, stored[member]])),
    after: Object.fromEntries(changed.map((member) => [member, write[member]])),
  };
}

/**
 * `expected_updated_at` equals the stored `updated_at` to the millisecond (design D4): the answer carries
 * the milliseconds (toMmtIsoMillis), so an echoed value matches the read it came from.
 */
export function sameMillisecond(stored: Date, expected: string): boolean {
  return stored.getTime() === new Date(expected).getTime();
}

/** 409 `conflict` unless `expected_updated_at` is the stored value (API-IDEM-04). */
export function assertFresh(stored: Date, expected: string): void {
  if (!sameMillisecond(stored, expected)) throw new ProblemException(ErrorCode.CONFLICT, 409);
}

/**
 * The text members of design D10 that are typed in Zawgyi, one `errors[]` item each. A member that is
 * absent, null or not text is skipped.
 */
export function zawgyiFields(text: Readonly<Record<string, unknown>>): FieldError[] {
  return Object.entries(text).flatMap(([field, value]) =>
    typeof value === 'string' && isZawgyi(value) ? [{ field, code: ErrorCode.ZAWGYI_TEXT }] : [],
  );
}

/** 400 `zawgyi_text` with one `errors[]` item per member typed in Zawgyi (API-SHAPE-05 · AD-FORM-13). */
export function assertNoZawgyi(text: Readonly<Record<string, unknown>>): void {
  const errors = zawgyiFields(text);
  if (errors.length > 0) throw new ProblemException(ErrorCode.ZAWGYI_TEXT, 400, { errors });
}

/**
 * 400 `validation` on `ids` unless `ids` is exactly the locked set, every id once, in any order
 * (P6.CAT.06 · P6.RSN.05 — the reorder set check).
 */
export function assertSameIdSet(ids: readonly string[], locked: ReadonlySet<string>): void {
  const exact =
    new Set(ids).size === ids.length &&
    ids.length === locked.size &&
    ids.every((id) => locked.has(id));
  if (!exact) {
    throw new ProblemException(ErrorCode.VALIDATION, 400, {
      errors: [{ field: 'ids', code: 'invalid_value' }],
    });
  }
}
