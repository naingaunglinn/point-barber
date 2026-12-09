import { describe, expect, it } from 'vitest';

import {
  EMPTY_SELECTION,
  hasChoices,
  parseSelection,
  withSelection,
  writeSelection,
} from './url-state';
import { isBookingOpen } from './open-state';

// add-public-booking-modal task 8.1 — the URL contract of FE-BK-00 / FE-BK-12 (QR link `?branch=b3`, barber card,
// unknown barber ignored).
const HAIRCUT = '0199a3f2-0000-7000-8000-000000000001';
const SHAVE = '0199a3f2-0000-7000-8000-000000000002';
const CELL = '0199a3f2-0000-7000-8000-0000000000e1';
const KO_AUNG = '0199a3f2-0000-7000-8000-0000000000a1';

describe('parseSelection', () => {
  it('the QR link ?branch=b3 names B3 and nothing else', () => {
    expect(parseSelection(new URLSearchParams('branch=b3'))).toEqual({
      ...EMPTY_SELECTION,
      branch: 'B3',
    });
  });

  it('a barber card link carries the branch and the barber', () => {
    const selection = parseSelection(new URLSearchParams(`book=1&branch=B3&barber=${KO_AUNG}`));
    expect(selection.branch).toBe('B3');
    expect(selection.barber).toBe(KO_AUNG);
  });

  it('an unknown barber and a malformed date, time or branch are ignored', () => {
    const selection = parseSelection(
      new URLSearchParams('branch=B3!&barber=ko-aung&date=05-10-2026&time=25:00&svc=nope'),
    );
    expect(selection).toEqual(EMPTY_SELECTION);
  });

  it('services keep their option cell by position, and a repeated service is dropped', () => {
    const selection = parseSelection(
      new URLSearchParams(
        `svc=${HAIRCUT},${SHAVE},${HAIRCUT}&opt=,${CELL}&loc=home&date=2026-10-05&time=15:00`,
      ),
    );
    expect(selection.services).toEqual([HAIRCUT, SHAVE]);
    expect(selection.options).toEqual([null, CELL]);
    expect(selection.location).toBe('home');
    expect(selection.date).toBe('2026-10-05');
    expect(selection.time).toBe('15:00');
  });
});

describe('writeSelection / withSelection', () => {
  it('writes book=1 first and leaves the empty members out; the round trip keeps the selection', () => {
    const selection = {
      ...EMPTY_SELECTION,
      branch: 'B3',
      services: [HAIRCUT, SHAVE],
      options: [null, CELL],
      barber: KO_AUNG,
      date: '2026-10-05',
      time: '15:00',
    };
    const text = writeSelection(selection).toString();
    expect(text.startsWith('book=1&branch=B3&svc=')).toBe(true);
    expect(text).not.toContain('loc=');
    expect(parseSelection(new URLSearchParams(text))).toEqual(selection);
  });

  it("replaces the booking members and keeps the page's own", () => {
    expect(
      withSelection('?x=1&book=1&branch=B1&time=10:00', { ...EMPTY_SELECTION, branch: 'B3' }),
    ).toBe('?x=1&book=1&branch=B3');
    expect(withSelection('?x=1&book=1&branch=B1', null)).toBe('?x=1');
    expect(withSelection('?book=1', null)).toBe('');
  });
});

describe('isBookingOpen / hasChoices', () => {
  it('opens on book=1 and on the /<locale>/book path, in that locale only', () => {
    expect(isBookingOpen('/en', new URLSearchParams('book=1'), 'en')).toBe(true);
    expect(isBookingOpen('/en/book', new URLSearchParams('branch=b3'), 'en')).toBe(true);
    expect(isBookingOpen('/my/book', new URLSearchParams(''), 'en')).toBe(false);
    expect(isBookingOpen('/en/branches/B3', new URLSearchParams('branch=B3'), 'en')).toBe(false);
  });

  it('a branch alone is not a choice; a service, a barber, a time or Home is', () => {
    expect(hasChoices({ ...EMPTY_SELECTION, branch: 'B3' })).toBe(false);
    expect(hasChoices({ ...EMPTY_SELECTION, services: [HAIRCUT], options: [null] })).toBe(true);
    expect(hasChoices({ ...EMPTY_SELECTION, barber: KO_AUNG })).toBe(true);
    expect(hasChoices({ ...EMPTY_SELECTION, location: 'home' })).toBe(true);
  });
});
