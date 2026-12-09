import { STATUS_BY_TABLE, type StatusCode, type StatusTable } from '@point/shared';

import { STATUS_MAP, type StatusMapTable, type Tone } from './status-map';

// The tone of a status code from the one status map (AD-CMP-05 · AD-IMPL-04), for a component that draws the
// tone itself — the left border of a calendar block — instead of a StatusBadge.

/** The tone of `code` in the status column `table`; throws for a pair the map does not hold. */
export function toneOfStatus<T extends StatusMapTable & StatusTable>(
  table: T,
  code: StatusCode<T>,
): Tone {
  const entry = Object.entries(STATUS_BY_TABLE[table]).find(([, value]) => value === code);
  const style =
    entry === undefined
      ? undefined
      : (STATUS_MAP[table] as Record<string, { tone: Tone }>)[entry[0]];
  if (style === undefined) throw new RangeError(`No status map entry for ${table} ${code}`);
  return style.tone;
}
