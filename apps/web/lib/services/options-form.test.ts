import { describe, expect, it } from 'vitest';

import { FIXTURE_IDS } from '@point/shared/testing';

import {
  type GroupDraft,
  bodyOf,
  draftsOf,
  emptyGroup,
  emptyValue,
  isDirty,
  issuesOf,
  mayAddGroup,
  move,
} from './options-form';

// add-option-services task 6.1 — the drafts of the Options tab and the OptionsSet they become (P2.OPT.02 ·
// P2-RULE-02 · AD-CMP-13): order = `sort_order`, an id where the row is stored, a blank English name left out,
// the two-group limit, and the shared schema's verdict (required names, 0 / 3 groups, a group without values).
const { COLOUR, LENGTH } = FIXTURE_IDS.hairColour.groups;
const { BLACK, BROWN, SHORT, MEDIUM, LONG } = FIXTURE_IDS.hairColour.values;
const group = (id: string, order: number, name: string, values: [string, string][]) => ({
  id,
  name_mm: `${name}-mm`,
  name_en: name,
  sort_order: order,
  values: values.map(([vid, vname], index) => ({
    id: vid,
    name_mm: `${vname}-mm`,
    name_en: vname === 'Medium' ? null : vname,
    sort_order: index + 1,
  })),
});
const VIEW = {
  groups: [
    group(LENGTH, 2, 'Length', [
      [SHORT, 'Short'],
      [MEDIUM, 'Medium'],
      [LONG, 'Long'],
    ]),
    group(COLOUR, 1, 'Colour', [
      [BLACK, 'Black'],
      [BROWN, 'Brown'],
    ]),
  ],
  variants: [],
};

describe('options form', () => {
  it('the drafts follow sort_order and a missing English name is blank', () => {
    const drafts = draftsOf(VIEW);
    expect(drafts.map((item) => item.name_en)).toStrictEqual(['Colour', 'Length']);
    expect(drafts[1]?.values.map((item) => item.name_en)).toStrictEqual(['Short', '', 'Long']);
    expect(isDirty(drafts, draftsOf(VIEW))).toBe(false);
  });

  it('the body keeps ids, drops a blank English name and sends new rows without an id', () => {
    const drafts = draftsOf(VIEW);
    const red = { ...emptyValue(), name_mm: 'အနီ', name_en: '  ' };
    const next: GroupDraft[] = [{ ...drafts[0]!, values: [...drafts[0]!.values, red] }, drafts[1]!];
    expect(bodyOf(next)).toStrictEqual({
      groups: [
        {
          id: COLOUR,
          name_mm: 'Colour-mm',
          name_en: 'Colour',
          values: [
            { id: BLACK, name_mm: 'Black-mm', name_en: 'Black' },
            { id: BROWN, name_mm: 'Brown-mm', name_en: 'Brown' },
            { name_mm: 'အနီ' },
          ],
        },
        {
          id: LENGTH,
          name_mm: 'Length-mm',
          name_en: 'Length',
          values: [
            { id: SHORT, name_mm: 'Short-mm', name_en: 'Short' },
            { id: MEDIUM, name_mm: 'Medium-mm' },
            { id: LONG, name_mm: 'Long-mm', name_en: 'Long' },
          ],
        },
      ],
    });
    expect(isDirty(next, drafts)).toBe(true);
    expect(issuesOf(next)).toStrictEqual([]);
  });

  it('move reorders one place and stops at the ends', () => {
    expect(move([1, 2, 3], 1, -1)).toStrictEqual([2, 1, 3]);
    expect(move([1, 2, 3], 1, 1)).toStrictEqual([1, 3, 2]);
    expect(move([1, 2, 3], 0, -1)).toStrictEqual([1, 2, 3]);
    expect(move([1, 2, 3], 2, 1)).toStrictEqual([1, 2, 3]);
  });

  it('a third group is not offered; 0 and 3 groups are option_groups_limit', () => {
    const drafts = draftsOf(VIEW);
    expect(mayAddGroup(drafts)).toBe(false);
    expect(mayAddGroup(drafts.slice(0, 1))).toBe(true);
    expect(issuesOf([])).toStrictEqual([{ path: 'groups', code: 'option_groups_limit' }]);
    const named = (item: GroupDraft): GroupDraft => ({
      ...item,
      name_mm: 'x',
      values: [{ ...emptyValue(), name_mm: 'y' }],
    });
    expect(issuesOf([named(emptyGroup()), named(emptyGroup()), named(emptyGroup())])).toStrictEqual([
      { path: 'groups', code: 'option_groups_limit' },
    ]);
  });

  it('a blank Myanmar name is required at its path; a group without values is too_small on its values', () => {
    const blank = { ...emptyGroup(), values: [emptyValue()] };
    expect(issuesOf([blank])).toStrictEqual([
      { path: 'groups.0.name_mm', code: 'required' },
      { path: 'groups.0.values.0.name_mm', code: 'required' },
    ]);
    expect(issuesOf([{ ...blank, name_mm: 'x', values: [] }])).toStrictEqual([
      { path: 'groups.0.values', code: 'too_small' },
    ]);
  });
});
