import { describe, expect, it } from 'vitest';

import { BookingStatus } from '@point/shared';

import { toneOfStatus } from './status-tone';
import { TONE_BORDER_CLASS, TONE_CLASS } from './tone';

// add-booking-calendar task 4.4 — the tone of a booking's status from the one map, and the border class that
// goes with it (design D8 · AD-CMP-05): BOOKED neutral, STARTED info, COMPLETED success, CANCELLED muted.

describe('toneOfStatus', () => {
  it('reads the tone of a booking status from the one status map', () => {
    expect(toneOfStatus('bookings', BookingStatus.BOOKED)).toBe('neutral');
    expect(toneOfStatus('bookings', BookingStatus.STARTED)).toBe('info');
    expect(toneOfStatus('bookings', BookingStatus.COMPLETED)).toBe('success');
    expect(toneOfStatus('bookings', BookingStatus.CANCELLED)).toBe('muted');
  });
});

describe('TONE_BORDER_CLASS', () => {
  it('has a left-border class for every tone TONE_CLASS has, and only token utilities', () => {
    expect(Object.keys(TONE_BORDER_CLASS).sort()).toStrictEqual(Object.keys(TONE_CLASS).sort());
    for (const classes of Object.values(TONE_BORDER_CLASS)) {
      expect(classes).toMatch(/^border-l-[a-z]+( text-muted-foreground)?$/);
      expect(classes).not.toMatch(/[#[]/);
    }
    expect(TONE_BORDER_CLASS.neutral).toBe('border-l-border');
    expect(TONE_BORDER_CLASS.info).toBe('border-l-info');
    expect(TONE_BORDER_CLASS.success).toBe('border-l-success');
    expect(TONE_BORDER_CLASS.muted).toContain('text-muted-foreground');
  });
});
