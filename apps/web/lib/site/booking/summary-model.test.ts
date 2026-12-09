import { describe, expect, it } from 'vitest';

import { CELL, SVC, options } from '../../../test/booking-options-fixture';
import { summaryModel } from './summary-model';
import { EMPTY_SELECTION } from './url-state';

// FE-BK-13 / FE-BK-15 — the summary from the choices: Haircut + Shave = 11,000 Ks in 45 min; the transport fee only at home.
const base = { ...EMPTY_SELECTION, branch: 'B3' };

describe('summaryModel', () => {
  it('Haircut + Shave: 11,000 Ks, 45 minutes, in the order added', () => {
    const model = summaryModel({
      locale: 'en',
      selection: { ...base, services: [SVC.haircut, SVC.shave], options: [null, null] },
      options: options(),
      branchName: 'Point 3.0',
    });
    expect(model.lines.map((l) => l.name)).toEqual(['Haircut', 'Shave']);
    expect(model.totalAmount).toBe(11000);
    expect(model.durationMinutes).toBe(45);
    expect(model.transportFeeAmount).toBeNull();
  });
  it('an option service counts only once its cell is chosen', () => {
    const pending = summaryModel({
      locale: 'en',
      selection: { ...base, services: [SVC.colour], options: [null] },
      options: options(),
      branchName: null,
    });
    expect(pending.lines).toEqual([]);
    const chosen = summaryModel({
      locale: 'en',
      selection: { ...base, services: [SVC.colour], options: [CELL.brownShort] },
      options: options(),
      branchName: null,
    });
    expect(chosen.lines[0]).toMatchObject({
      detail: 'Brown · Short',
      priceAmount: 28000,
      durationMinutes: 90,
    });
  });
  it('at home the transport fee is added to the total', () => {
    const model = summaryModel({
      locale: 'en',
      selection: { ...base, location: 'home', services: [SVC.haircut], options: [null] },
      options: options({ transport_fee_amount: 3000 }),
      branchName: null,
    });
    expect(model.transportFeeAmount).toBe(3000);
    expect(model.totalAmount).toBe(11000);
  });
  it('before the options arrive it is empty', () => {
    const model = summaryModel({
      locale: 'en',
      selection: base,
      options: undefined,
      branchName: null,
    });
    expect(model.lines).toEqual([]);
    expect(model.totalAmount).toBe(0);
  });
});
