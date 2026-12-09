import { describe, expect, it } from 'vitest';

import { firstStep, missingFor, nextStep } from './steps';
import { EMPTY_SELECTION } from './url-state';

// add-public-booking-modal task 8.3 — "Continue disabled with the missing item named" (FE-BK-13).
describe('steps', () => {
  it('starts at the branch only when the address names none', () => {
    expect(firstStep(EMPTY_SELECTION, ['B1', 'B3'])).toBe('branch');
    expect(firstStep({ ...EMPTY_SELECTION, branch: 'B3' }, ['B1', 'B3'])).toBe('services');
    expect(firstStep({ ...EMPTY_SELECTION, branch: 'B9' }, ['B1', 'B3'])).toBe('branch');
  });

  it('runs Services → Barber → Time → Details → Confirm', () => {
    expect(nextStep('branch')).toBe('services');
    expect(nextStep('services')).toBe('barber');
    expect(nextStep('time')).toBe('details');
    expect(nextStep('confirm')).toBeNull();
  });

  it('names the missing item of the current step', () => {
    expect(missingFor('branch', EMPTY_SELECTION)).toBe('branch');
    expect(missingFor('services', { ...EMPTY_SELECTION, branch: 'B3' })).toBe('services');
    expect(missingFor('time', { ...EMPTY_SELECTION, date: '2026-10-05' })).toBe('time');
    expect(
      missingFor('time', { ...EMPTY_SELECTION, date: '2026-10-05', time: '15:00' }),
    ).toBeNull();
  });

  it('"Any available barber" is a complete answer', () => {
    expect(missingFor('barber', EMPTY_SELECTION)).toBeNull();
  });
});
