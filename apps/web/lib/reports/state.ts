import {
  type BusinessDate,
  type DatePreset,
  type ReportCatalogItem,
  dateRangeForPreset,
} from '@point/shared';
import { ALL_BRANCHES, type FilterPreset } from '@point/ui';

// The state of a report screen and its address (add-reports-sales spec "The report screen follows one layout" ·
// AD-RPT-01 · reading 14 · design D14): the range, the branch, the compare switch, the report's own filters, the
// chosen detail and its sort. The address holds all of them, so a reload shows the same table; the page cursor
// and the preset's name are not in it (a reload opens the first page, and shows the range as dates).

export interface ReportState {
  readonly from: BusinessDate;
  readonly to: BusinessDate;
  /** Which preset made the range; not in the address. */
  readonly preset: FilterPreset | undefined;
  /** A branch id, or ALL_BRANCHES — the branches of the caller's grant, no `branch_id` sent. */
  readonly branch: string;
  readonly compare: boolean;
  /** The report's own filter parameters, e.g. `employee_id` → ids. */
  readonly filters: Readonly<Record<string, readonly string[]>>;
  readonly detail: string | undefined;
  readonly sort: string | undefined;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const PRESET_OF_CATALOGUE: Readonly<Record<ReportCatalogItem['default_preset'], DatePreset>> = {
  today: 'today',
  this_month: 'thisMonth',
};

/**
 * The range of a preset, its end never after today (reading 14): "This week" and "This month" end later than
 * today, but a report may not look ahead, so `to` is sent as the earlier of the preset's end and today.
 */
export function rangeOfPreset(
  preset: DatePreset,
  today: BusinessDate,
): { from: BusinessDate; to: BusinessDate } {
  const range = dateRangeForPreset(preset, today);
  return { from: range.from, to: range.to > today ? today : range.to };
}

/** The range a report opens on: the catalogue's `default_preset` (AD-RPT-02). */
export function defaultRange(item: ReportCatalogItem, today: BusinessDate) {
  return rangeOfPreset(PRESET_OF_CATALOGUE[item.default_preset], today);
}

/** The state an address and the catalogue item describe; an unknown filter or detail is dropped. */
export function stateFromSearch(
  search: URLSearchParams,
  item: ReportCatalogItem,
  today: BusinessDate,
  branchIds: readonly string[],
  allowAll: boolean,
): ReportState {
  const from = search.get('from') ?? '';
  const to = search.get('to') ?? '';
  const ranged = DATE.test(from) && DATE.test(to);
  const range = ranged ? { from, to } : defaultRange(item, today);
  const asked = search.get('branch_id') ?? '';
  const branch = branchIds.includes(asked)
    ? asked
    : allowAll || branchIds.length <= 1
      ? ALL_BRANCHES
      : (branchIds[0] ?? ALL_BRANCHES);
  const detail = search.get('detail') ?? '';
  const sort = search.get('sort') ?? '';
  return {
    ...range,
    preset: ranged ? undefined : item.default_preset === 'today' ? 'today' : 'thisMonth',
    branch,
    compare: search.get('compare') === 'true',
    filters: Object.fromEntries(
      item.filters
        .map((param) => [param, search.getAll(param)] as const)
        .filter(([, values]) => values.length > 0),
    ),
    detail: item.details.includes(detail) ? detail : undefined,
    sort: sort === '' ? undefined : sort,
  };
}

/** The address search: the members of the state, the page's other parameters kept. */
export function searchOf(state: ReportState, current: URLSearchParams): URLSearchParams {
  const next = new URLSearchParams(current);
  for (const key of [
    'from',
    'to',
    'branch_id',
    'compare',
    'detail',
    'sort',
    ...Object.keys(state.filters),
  ]) {
    next.delete(key);
  }
  next.set('from', state.from);
  next.set('to', state.to);
  if (state.branch !== ALL_BRANCHES) next.set('branch_id', state.branch);
  if (state.compare) next.set('compare', 'true');
  for (const [param, values] of Object.entries(state.filters)) {
    for (const value of values) next.append(param, value);
  }
  if (state.detail !== undefined) next.set('detail', state.detail);
  if (state.sort !== undefined) next.set('sort', state.sort);
  return next;
}

/** The request of the state: the same members, and the page cursor of a detail. */
export function queryOf(state: ReportState, cursor: string | null): string {
  const query = searchOf(state, new URLSearchParams());
  if (state.detail !== undefined && cursor !== null) query.set('cursor', cursor);
  return query.toString();
}
