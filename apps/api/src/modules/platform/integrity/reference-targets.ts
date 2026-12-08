// The reference check of `integrity.check_weekly` (add-jobs-panel design D7 · system design §3.1 (d) ·
// JP8): three tables hold a polymorphic `entity_type` + `entity_id` with no foreign key. For each type the
// map names, one anti-join counts the rows whose target row is missing. Report only: it writes nothing.

/** At most this many ids per count in the report (design D7). */
export const REPORT_ID_CAP = 20;

export const REFERENCE_SOURCES = [
  { table: 'attachments', liveOnly: true },
  { table: 'audit_events', liveOnly: false },
  { table: 'notifications', liveOnly: false },
] as const;
export type ReferenceSource = (typeof REFERENCE_SOURCES)[number]['table'];

export interface ReferenceCounts {
  checked: number;
  dangling: number;
  /** Rows with an `entity_id` whose type is not in the map — never a finding (JP8). */
  unchecked: number;
}

export interface ReferenceReport {
  readonly counts: Record<ReferenceSource, ReferenceCounts>;
  readonly findings: Record<string, string[]>;
}

/**
 * entity_type → table, from the tables that have a uuid `id` plus the two table-less types `site`
 * (companies) and `uploads` (users). `exports` is a table since DB Part 8 v1.3: an `attachments` row of
 * `entity_type = 'exports'` points to its export row.
 */
export function referenceTargets(tablesWithId: readonly string[]): ReadonlyMap<string, string> {
  const map = new Map<string, string>(tablesWithId.map((table) => [table, table]));
  map.set('site', 'companies');
  map.set('uploads', 'users');
  return map;
}

/** The table a row of `source` with `entityType` points to; none when the type is unchecked. */
export function targetOf(
  targets: ReadonlyMap<string, string>,
  source: ReferenceSource,
  entityType: string,
): string | undefined {
  // Notifications are hard-deleted by the purge (D-DAT-05 exception): a pointer to one is not followed.
  if (source !== 'attachments' && entityType === 'notifications') return undefined;
  return targets.get(entityType);
}
