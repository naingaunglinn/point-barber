import type { LeaveType } from '@point/shared';

// The reorder diff of add-leave-types design D9 (LT2 · P2.LVT.03): the non-archived rows are numbered 1 … n in
// the new order and a request goes out only for a row whose stored `sort_order` differs. When a status chip
// hides some rows, the shown rows take the places the shown rows held and the hidden ones keep theirs, so the
// numbering still runs over every non-archived row and no hidden row changes place.

export interface SortChange {
  readonly id: string;
  readonly sort_order: number;
  readonly expected_updated_at: string;
}

/**
 * @param live every non-archived row, in the order the API sent (sort_order, name, id)
 * @param shownIds the ids the list shows, in their new order (the same set the list was given)
 */
export function sortChanges(live: readonly LeaveType[], shownIds: readonly string[]): SortChange[] {
  const byId = new Map(live.map((row) => [row.id, row]));
  const shown = new Set(shownIds);
  const queue = shownIds.flatMap((id) => byId.get(id) ?? []);
  let next = 0;
  const numbered = live.map((row) => (shown.has(row.id) ? (queue[next++] ?? row) : row));
  return numbered.flatMap((row, index) =>
    row.sort_order === index + 1
      ? []
      : [{ id: row.id, sort_order: index + 1, expected_updated_at: row.updated_at }],
  );
}
