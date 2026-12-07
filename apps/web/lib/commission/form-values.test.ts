import { describe, expect, it } from 'vitest';

import { CommissionPlanStatus, moneyFromWire } from '@point/shared';

import { PLANS } from '../../test/commission-fixtures';
import {
  createBody,
  emptyPlanValues,
  fromOf,
  planValues,
  tierSummary,
  updateBody,
  violationOf,
} from './form-values';

// add-commission-plans task 5.4 / 5.5 — the form's values and the bodies they become (P5.COM.02 / 04 · D2).
describe('commission form values', () => {
  it('a stored plan round-trips: its values give no changed member but the stale check', () => {
    const stored = planValues(PLANS.point);
    expect(updateBody(stored, stored, PLANS.point.updated_at)).toStrictEqual({
      expected_updated_at: PLANS.point.updated_at,
    });
    expect(stored.tiers).toStrictEqual([
      { to: moneyFromWire(2_250_000), rate: '15' },
      { to: null, rate: '20' },
    ]);
  });

  it('From is the end of the row above — 0, then the To of each row; an open row above does not move it', () => {
    const { tiers } = planValues(PLANS.point);
    expect([fromOf(tiers, 0), fromOf(tiers, 1)]).toStrictEqual([0n, 2_250_000n]);
    expect(
      fromOf(
        [
          { to: null, rate: '1' },
          { to: null, rate: '2' },
        ],
        1,
      ),
    ).toBe(0n);
  });

  it('a cleared English name or description is null; a changed status is sent as its code', () => {
    const stored = planValues(PLANS.v2);
    const edited = {
      ...stored,
      name_en: '',
      description: 'x',
      status: CommissionPlanStatus.INACTIVE,
    };
    expect(updateBody(edited, stored, 'T')).toStrictEqual({
      expected_updated_at: 'T',
      name_en: null,
      description_mm: 'x',
      status: CommissionPlanStatus.INACTIVE,
    });
  });

  it('create sends no blank optional member, the amounts as integers and the rate as a number', () => {
    const values = { ...emptyPlanValues(), name_mm: 'A', tiers: [{ to: null, rate: ' 12.50 ' }] };
    expect(createBody(values)).toStrictEqual({
      name_mm: 'A',
      tiers: [{ from_amount: 0, to_amount: null, rate_percent: 12.5 }],
    });
  });

  it('violationOf reads a blank rate as 0, so the structure is still judged; the API reasons come back', () => {
    expect(violationOf([{ to: null, rate: '' }])).toBeNull();
    expect(
      violationOf([
        { to: null, rate: '5' },
        { to: null, rate: '' },
      ]),
    ).toStrictEqual({
      reason: 'middle_open',
      tier_order: 1,
    });
    expect(
      violationOf([
        { to: moneyFromWire(10), rate: '100.01' },
        { to: null, rate: '1' },
      ]),
    ).toStrictEqual({
      reason: 'rate_out_of_range',
      tier_order: 1,
    });
  });

  it('the summary reads "0 – 2,250,000 Ks · 15 %" per tier, in the language of the screen', () => {
    expect(tierSummary(PLANS.point.tiers, { locale: 'en', noLimit: 'no limit' })).toBe(
      '0 – 2,250,000 Ks · 15 %; 2,250,000 – no limit · 20 %',
    );
    expect(tierSummary(PLANS.flat.tiers, { locale: 'en', noLimit: 'no limit' })).toBe(
      '0 – no limit · 12.5 %',
    );
  });
});
