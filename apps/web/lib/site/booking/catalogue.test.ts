import { describe, expect, it } from 'vitest';

import { CELL, SVC, options } from '../../../test/booking-options-fixture';
import {
  cellOf,
  figuresOf,
  homeBarbersOf,
  visibleServices,
  withService,
  withoutService,
} from './catalogue';
import { EMPTY_SELECTION } from './url-state';

// add-public-booking-modal 9.2 / 9.3 — price and duration of a service or of its chosen option cell, the home list,
// and the selection with a service added or removed (services and option cells stay aligned).
const data = options();
const svc = (id: string) => data.services.find((s) => s.id === id)!;

describe('figuresOf', () => {
  it('a simple service has its own price and duration', () => {
    expect(figuresOf(svc(SVC.haircut), null, 'en')).toEqual({
      priceAmount: 8000,
      durationMinutes: 30,
    });
  });
  it('an option service has none until a cell is chosen, then the cell figures and labels', () => {
    expect(figuresOf(svc(SVC.colour), null, 'en')).toBeNull();
    expect(figuresOf(svc(SVC.colour), CELL.brownShort, 'en')).toEqual({
      priceAmount: 28000,
      durationMinutes: 90,
      detail: 'Brown · Short',
    });
  });
  it('an unknown cell is not a cell', () => {
    expect(cellOf(svc(SVC.colour), 'nope')).toBeUndefined();
  });
});

describe('the home list', () => {
  it('only services a home barber does', () => {
    expect(homeBarbersOf(data, SVC.haircut).map((b) => b.name_en)).toEqual(['Ko Aung']);
    expect(visibleServices(data, 'home').map((s) => s.name_en)).toEqual(['Haircut']);
    expect(visibleServices(data, 'shop')).toHaveLength(4);
  });
});

describe('withService / withoutService', () => {
  it('adds at the end with its cell, once; removes both entries', () => {
    const one = withService(EMPTY_SELECTION, SVC.haircut, null);
    const two = withService(one, SVC.colour, CELL.brownShort);
    expect(two.services).toEqual([SVC.haircut, SVC.colour]);
    expect(two.options).toEqual([null, CELL.brownShort]);
    expect(withService(two, SVC.haircut, null)).toBe(two);
    const back = withoutService(two, SVC.haircut);
    expect(back.services).toEqual([SVC.colour]);
    expect(back.options).toEqual([CELL.brownShort]);
  });
});
