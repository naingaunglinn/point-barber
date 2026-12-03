import { createHash } from 'node:crypto';

// The fingerprint of the inputs a Calculate used (P5-RULE-09 (c) · design D5): ten SHA-256 digests of the
// canonical (id-ordered, key-sorted) JSON of each input group. Calculate stores it, the run read and
// `add-payroll-finalize-pay` recompute it from the same loaders and compare. `payments` are no input.

/** The ten groups, in the order `changed` is reported. */
export const FINGERPRINT_GROUPS = [
  'sales',
  'refunds',
  'attendance',
  'leaves',
  'shifts',
  'salaries',
  'assignments',
  'receivables',
  'settings',
  'runs',
] as const;
export type FingerprintGroup = (typeof FINGERPRINT_GROUPS)[number];

/** The rows (or the one object, for `settings`) of every group; money may be `bigint`. */
export type FingerprintInputs = Record<FingerprintGroup, unknown>;
export type InputsFingerprint = Record<FingerprintGroup, string>;

/** JSON with sorted object keys and `bigint` as a decimal string, so equal data gives equal text. */
export function canonicalJson(value: unknown): string {
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'bigint') return JSON.stringify(value.toString());
  if (value instanceof Date) return JSON.stringify(value.toISOString());
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, member]) => member !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([key, member]) => `${JSON.stringify(key)}:${canonicalJson(member)}`);
    return `{${entries.join(',')}}`;
  }
  return JSON.stringify(value);
}

const idOf = (row: unknown): string => {
  if (typeof row === 'object' && row !== null && 'id' in row) {
    const id = (row as { id: unknown }).id;
    if (typeof id === 'string') return id;
  }
  return '';
};

/** A list is ordered by `id` (then by its own text, for rows without one); anything else is as is. */
function canonicalGroup(rows: unknown): string {
  if (!Array.isArray(rows)) return canonicalJson(rows);
  const keyed = rows.map((row): [string, string] => [idOf(row), canonicalJson(row)]);
  keyed.sort(([ida, texta], [idb, textb]) =>
    ida !== idb ? (ida < idb ? -1 : 1) : texta < textb ? -1 : texta > textb ? 1 : 0,
  );
  return `[${keyed.map(([, text]) => text).join(',')}]`;
}

const sha256 = (text: string): string => createHash('sha256').update(text, 'utf8').digest('hex');

export function fingerprint(inputs: FingerprintInputs): InputsFingerprint {
  const out = {} as Record<FingerprintGroup, string>;
  for (const group of FINGERPRINT_GROUPS) out[group] = sha256(canonicalGroup(inputs[group]));
  return out;
}

/** The groups whose digest differs, in the order of the ten keys (the `stale` warning's `changed`). */
export function changedGroups(
  stored: Partial<Record<FingerprintGroup, string>>,
  current: InputsFingerprint,
): FingerprintGroup[] {
  return FINGERPRINT_GROUPS.filter((group) => stored[group] !== current[group]);
}
