import { describe, expect, it } from 'vitest';

import { ServiceStatus } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';

import { BRANCH_LIST, CATEGORY, serviceDetail } from '../../test/service-fixtures';
import {
  STATE,
  branchesFormSchema,
  createBody,
  createFormSchema,
  detailsBody,
  detailsFormSchema,
  emptyServiceValues,
  itemIndexOf,
  serviceValues,
  websiteBody,
} from './form-values';

// add-service-catalogue task 7.5 / 7.6 / 7.7 — the service form's values and the bodies they become (P2.SVC.02
// · P2.SVC.04 · P2.SVC.06 · AD-FORM-03 / 04 · design D11): the API's own schemas decide the messages.
const { B1, B2, B3 } = FIXTURE_IDS.branches;
const TOKEN = '2026-10-05T09:00:00.000+06:30';
const stored = serviceValues(serviceDetail(), BRANCH_LIST);
const all = () => true;
const onlyB3 = (id: string) => id === B3;

describe('the create body', () => {
  const filled = () => ({
    ...emptyServiceValues(BRANCH_LIST),
    category_id: CATEGORY.id,
    name_mm: 'ကလေးဆံပင်ညှပ်',
    name_en: 'Kids haircut',
  });

  it('sends the filled members, pricing mode 1 and a row for every ticked branch only', () => {
    const values = filled();
    values.branches = values.branches.map((row) =>
      row.branch_id === B3 ? { ...row, sold: true, duration: '20' } : row,
    );
    expect(createBody(values)).toStrictEqual({
      category_id: CATEGORY.id,
      name_mm: 'ကလေးဆံပင်ညှပ်',
      name_en: 'Kids haircut',
      pricing_mode: 1,
      buffer_minutes: 0,
      branches: [{ branch_id: B3, sold: true, duration_minutes: 20 }],
    });
  });

  it('sends no branches when none is ticked, and leaves blank optional texts out', () => {
    const body = createBody({ ...filled(), name_en: '  ', description_mm: '' });
    expect(body).not.toHaveProperty('branches');
    expect(body).not.toHaveProperty('name_en');
    expect(body).not.toHaveProperty('description_mm');
  });

  it('the schema: no category → required; no name → required; a ticked branch without minutes → required', () => {
    const result = createFormSchema.safeParse({
      ...emptyServiceValues(BRANCH_LIST),
      branches: emptyServiceValues(BRANCH_LIST).branches.map((row) => ({ ...row, sold: true })),
    });
    expect(result.success).toBe(false);
    const paths = result.error?.issues.map((issue) => issue.path.join('.')) ?? [];
    expect(paths).toStrictEqual(
      expect.arrayContaining([
        'category_id',
        'name_mm',
        'branches.0.duration_minutes',
        'branches.2.duration_minutes',
      ]),
    );
  });

  it('the bounds of the API: buffer 120 / 121 and duration 1440 / 1441', () => {
    const base = filled();
    const ticked = (duration: string, buffer: string) => ({
      ...base,
      buffer_minutes: buffer,
      branches: base.branches.map((row, index) =>
        index === 0 ? { ...row, sold: true, duration } : row,
      ),
    });
    expect(createFormSchema.safeParse(ticked('1440', '120')).success).toBe(true);
    expect(createFormSchema.safeParse(ticked('1441', '120')).success).toBe(false);
    expect(createFormSchema.safeParse(ticked('0', '120')).success).toBe(false);
    expect(createFormSchema.safeParse(ticked('30', '121')).success).toBe(false);
    expect(createFormSchema.safeParse(ticked('30', 'abc')).success).toBe(false);
  });
});

describe('the Details body', () => {
  it('sends only the changed members and the stored updated_at', () => {
    const values = { ...stored, buffer_minutes: '5', name_en: 'Hair cut' };
    expect(detailsBody(values, stored, TOKEN)).toStrictEqual({
      name_en: 'Hair cut',
      buffer_minutes: 5,
      expected_updated_at: TOKEN,
    });
  });

  it('a cleared description is null; Inactive is status 0', () => {
    const was = serviceValues(serviceDetail({ description_en: 'Cut' }), BRANCH_LIST);
    const values = { ...was, description_en: '', status: STATE.INACTIVE };
    expect(detailsBody(values, was, TOKEN)).toStrictEqual({
      description_en: null,
      status: ServiceStatus.INACTIVE,
      expected_updated_at: TOKEN,
    });
  });

  it('never touches the Website members or the branches', () => {
    const values = { ...stored, show_on_website: false, public_description_mm: 'x' };
    expect(detailsBody(values, stored, TOKEN)).toStrictEqual({ expected_updated_at: TOKEN });
    expect(detailsFormSchema(stored, TOKEN).safeParse(values).success).toBe(true);
  });
});

describe('the Website body', () => {
  it('sends the switch and the public texts that changed', () => {
    const values = { ...stored, show_on_website: false, public_description_en: 'A cut' };
    expect(websiteBody(values, stored, TOKEN)).toStrictEqual({
      show_on_website: false,
      public_description_en: 'A cut',
      expected_updated_at: TOKEN,
    });
  });
});

describe('the Branches body', () => {
  const change = (id: string, member: object) => ({
    ...stored,
    branches: stored.branches.map((row) => (row.branch_id === id ? { ...row, ...member } : row)),
  });

  it('sends the changed rows only (Haircut 30 → 25 at B3)', () => {
    const schema = branchesFormSchema(stored, all);
    const parsed = schema.safeParse(change(B3, { duration: '25' }));
    expect(parsed.data).toStrictEqual({
      items: [{ branch_id: B3, sold: true, duration_minutes: 25 }],
    });
  });

  it('an un-ticked row that was sold keeps its stored duration', () => {
    const parsed = branchesFormSchema(stored, all).safeParse(change(B1, { sold: false }));
    expect(parsed.data).toStrictEqual({
      items: [{ branch_id: B1, sold: false, duration_minutes: 30 }],
    });
  });

  it('sends nothing for a branch the caller may not change, even when its input differs', () => {
    const values = change(B1, { duration: '99' });
    expect(branchesFormSchema(stored, onlyB3).safeParse(values).data).toStrictEqual({ items: [] });
  });

  it('a branch with no stored row starts un-sold and sends a row once ticked with minutes', () => {
    const none = serviceValues(serviceDetail({ branches: [] }), BRANCH_LIST);
    expect(none.branches.every((row) => !row.sold && row.duration === '')).toBe(true);
    const ticked = {
      ...none,
      branches: none.branches.map((row) =>
        row.branch_id === B2 ? { ...row, sold: true, duration: '20' } : row,
      ),
    };
    expect(branchesFormSchema(none, all).safeParse(ticked).data).toStrictEqual({
      items: [{ branch_id: B2, sold: true, duration_minutes: 20 }],
    });
    // Ticked without minutes: the message sits on the row's own duration.
    const bare = branchesFormSchema(none, all).safeParse({
      ...ticked,
      branches: ticked.branches.map((row) => (row.sold ? { ...row, duration: '' } : row)),
    });
    expect(bare.error?.issues[0]?.path.join('.')).toBe('items.0.duration_minutes');
  });

  it('itemIndexOf names the n of items.<n> a row is sent as', () => {
    const values = change(B3, { duration: '25' });
    const rows = values.branches.map((row) =>
      row.branch_id === B2 ? { ...row, sold: false } : row,
    );
    expect(itemIndexOf(rows, stored.branches, all, B2)).toBe(0);
    expect(itemIndexOf(rows, stored.branches, all, B3)).toBe(1);
    expect(itemIndexOf(rows, stored.branches, all, B1)).toBe(-1);
  });
});
