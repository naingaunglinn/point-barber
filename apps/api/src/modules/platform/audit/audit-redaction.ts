import {
  type AuditChange,
  AUDIT_REDACTED_KEYS,
  AUDIT_REDACTED_KEY_SUFFIX,
  AUDIT_REDACTED_VALUE,
} from '@point/shared';

// Read-time redaction and the field-level diff of P8.AUD.02 (add-audit-log-screen design D5 · D6 · readings 3 and 7 ·
// P8-RULE-06 · CG-SEC-10). Pure functions: the list never reads an image, the detail masks both images first, so a
// masked key reads `"•••"` on both sides and is never "changed".

export type Image = Readonly<Record<string, unknown>>;

const MASKED = new Set<string>(AUDIT_REDACTED_KEYS);

const isMasked = (key: string): boolean =>
  MASKED.has(key) || key.endsWith(AUDIT_REDACTED_KEY_SUFFIX);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Replaces the value of every masked key at any depth; anything else is copied as stored. */
export function redactValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactValue);
  if (!isRecord(value)) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, inner]) => [
      key,
      isMasked(key) ? AUDIT_REDACTED_VALUE : redactValue(inner),
    ]),
  );
}

/** A stored image as a redacted object; a stored value that is no object (null) stays null. */
export function redactImage(image: unknown): Record<string, unknown> | null {
  const masked = redactValue(image);
  return isRecord(masked) ? masked : null;
}

/** Deep JSON equality of two values read from `jsonb` (key order does not matter). */
function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, index) => sameJson(item, b[index]));
  }
  if (isRecord(a) && isRecord(b)) {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    return [...keys].every((key) => sameJson(a[key] ?? null, b[key] ?? null));
  }
  return false;
}

const byField = (a: AuditChange, b: AuditChange): number =>
  a.field < b.field ? -1 : a.field > b.field ? 1 : 0;

/**
 * `changes[]` of two redacted images: the union of keys, equal values dropped (a key missing on one side counts as
 * null), sorted by field, `label_key = field.<entity_type>.<field>`. An INSERT (no before image) lists every non-null
 * key of the after image, a DELETE (no after image) every non-null key of the before image (reading 7).
 */
export function changesOf(
  entityType: string,
  before: Image | null,
  after: Image | null,
): AuditChange[] {
  const keys = new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})]);
  const changes: AuditChange[] = [];
  for (const field of keys) {
    const was = before?.[field] ?? null;
    const now = after?.[field] ?? null;
    if (sameJson(was, now)) continue;
    changes.push({ field, label_key: `field.${entityType}.${field}`, before: was, after: now });
  }
  return changes.sort(byField);
}
