import {
  CATALOGUE_CODE_PREFIX,
  type OptionGroupDto,
  type OptionsSetBody,
  type OptionsViewDto,
  OptionLimits,
  optionsSetSchema,
} from '@point/shared';

// add-option-services task 6.1 — the Options tab's form state and the body it becomes (P2.OPT.02 · design D9 ·
// AD-SVC-02 · AD-CMP-13 · AD-FORM-09 · P2-RULE-02). The tab holds the groups and their values as drafts: every
// input is its text, a new row has no `id`, the position of a group and of a value is its order
// (replace semantics — a row that is missing from the body is archived). Pure functions, so the rules are tested
// without a screen.

export interface ValueDraft {
  /** A stable key for the list: the stored id, or `new-<n>` for a row added here. */
  readonly key: string;
  readonly id?: string;
  readonly name_mm: string;
  readonly name_en: string;
}

export interface GroupDraft {
  readonly key: string;
  readonly id?: string;
  readonly name_mm: string;
  readonly name_en: string;
  readonly values: readonly ValueDraft[];
}

let added = 0;
const newKey = (): string => `new-${(added += 1)}`;

const textOf = (value: string | null): string => value ?? '';

/** The drafts of the stored groups (`OptionsView`), in `sort_order`. */
export function draftsOf(view: Pick<OptionsViewDto, 'groups'>): GroupDraft[] {
  const byOrder = (a: { sort_order: number }, b: { sort_order: number }) =>
    a.sort_order - b.sort_order;
  return [...view.groups].sort(byOrder).map((group: OptionGroupDto) => ({
    key: group.id,
    id: group.id,
    name_mm: group.name_mm,
    name_en: textOf(group.name_en),
    values: [...group.values].sort(byOrder).map((value) => ({
      key: value.id,
      id: value.id,
      name_mm: value.name_mm,
      name_en: textOf(value.name_en),
    })),
  }));
}

export const emptyValue = (): ValueDraft => ({ key: newKey(), name_mm: '', name_en: '' });
export const emptyGroup = (): GroupDraft => ({
  key: newKey(),
  name_mm: '',
  name_en: '',
  values: [emptyValue()],
});

/** The add-group control is disabled at two groups (AD-CMP-13 · D-SVC-05). */
export const mayAddGroup = (groups: readonly GroupDraft[]): boolean =>
  groups.length < OptionLimits.GROUPS_MAX;

/** Moves the row at `index` by `delta` places; a move past an end changes nothing. */
export function move<T>(list: readonly T[], index: number, delta: -1 | 1): T[] {
  const to = index + delta;
  if (to < 0 || to >= list.length) return [...list];
  const next = [...list];
  const [item] = next.splice(index, 1);
  next.splice(to, 0, item as T);
  return next;
}

/** True when the groups differ from the stored ones: the Save button of a clean form has nothing to send. */
export const isDirty = (groups: readonly GroupDraft[], stored: readonly GroupDraft[]): boolean =>
  JSON.stringify(groups.map(plain)) !== JSON.stringify(stored.map(plain));
const plain = (group: GroupDraft) => ({
  id: group.id,
  name_mm: group.name_mm,
  name_en: group.name_en,
  values: group.values.map((value) => ({
    id: value.id,
    name_mm: value.name_mm,
    name_en: value.name_en,
  })),
});

/** The request: an `id` where the row is stored, no `name_en` where the English text is blank (D-DB-04). */
export function bodyOf(groups: readonly GroupDraft[]): Record<string, unknown> {
  const name = (row: { name_mm: string; name_en: string }) => ({
    name_mm: row.name_mm,
    ...(row.name_en.trim() === '' ? {} : { name_en: row.name_en }),
  });
  return {
    groups: groups.map((group) => ({
      ...(group.id === undefined ? {} : { id: group.id }),
      ...name(group),
      values: group.values.map((value) => ({
        ...(value.id === undefined ? {} : { id: value.id }),
        ...name(value),
      })),
    })),
  };
}

export interface OptionsIssue {
  /** Where it sits: `groups`, `groups.0.name_mm`, `groups.0.values`, `groups.0.values.1.name_mm` … */
  readonly path: string;
  readonly code: string;
}

/** The shared schema's own verdict on the drafts, as the issues the API would answer (the form shows them under their field). */
export function issuesOf(groups: readonly GroupDraft[]): OptionsIssue[] {
  const parsed = optionsSetSchema.safeParse(bodyOf(groups));
  if (parsed.success) return [];
  return parsed.error.issues.map((issue) => {
    const path = issue.path.join('.');
    if (issue.message.startsWith(CATALOGUE_CODE_PREFIX)) {
      return { path, code: issue.message.slice(CATALOGUE_CODE_PREFIX.length) };
    }
    // A blank Myanmar name is "required" (AD-FORM-01), not a too-short text.
    return {
      path,
      code: issue.code === 'too_small' && path.endsWith('name_mm') ? 'required' : issue.code,
    };
  });
}

export type { OptionsSetBody };
