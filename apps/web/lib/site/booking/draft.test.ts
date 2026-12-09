// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';

import {
  DRAFT_KEY,
  EMPTY_DRAFT,
  draftHasContent,
  readDraft,
  removeDraft,
  useBookingDraft,
  writeDraft,
} from './draft';
import { EMPTY_SELECTION } from './url-state';

// add-public-booking-modal task 8.4 — the draft of FE-BK-12 / ADR-004 / owner PB-H = A: the tab's session storage
// holds the choices, the typed details and the token; the booking page removes it when its token equals the draft's.
const TOKEN = 'B'.repeat(43);

beforeEach(() => window.sessionStorage.clear());

describe('the draft', () => {
  it('keeps what was typed and the token across a reload', () => {
    writeDraft({ ...EMPTY_DRAFT, name: 'Ma Hla', phone: '09 4600 3344', token: TOKEN });
    expect(readDraft()).toMatchObject({ name: 'Ma Hla', phone: '09 4600 3344', token: TOKEN });
  });

  it('ignores a damaged or foreign value', () => {
    window.sessionStorage.setItem(DRAFT_KEY, '{"name":1}');
    expect(readDraft()).toBeNull();
    window.sessionStorage.setItem(DRAFT_KEY, 'not json');
    expect(readDraft()).toBeNull();
  });

  it('is removed by the page whose token equals the draft token, and by no other', () => {
    writeDraft({ ...EMPTY_DRAFT, token: TOKEN });
    removeDraft('C'.repeat(43));
    expect(readDraft()).not.toBeNull();
    removeDraft(TOKEN);
    expect(readDraft()).toBeNull();
  });

  it('has content only with a choice or a typed detail', () => {
    expect(draftHasContent(EMPTY_DRAFT)).toBe(false);
    expect(draftHasContent({ ...EMPTY_DRAFT, note: '  ' })).toBe(false);
    expect(draftHasContent({ ...EMPTY_DRAFT, name: 'Ma Hla' })).toBe(true);
    expect(
      draftHasContent({ ...EMPTY_DRAFT, selection: { ...EMPTY_SELECTION, barber: 'x' } }),
    ).toBe(true);
  });

  it('useBookingDraft is null until storage is read, then saves each change', () => {
    window.sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ ...EMPTY_DRAFT, name: 'Ko Phyo' }));
    const { result } = renderHook(() => useBookingDraft());
    expect(result.current.draft?.name).toBe('Ko Phyo');
    act(() => result.current.update({ phone: '09 4600 3344' }));
    expect(readDraft()?.phone).toBe('09 4600 3344');
    act(() => result.current.clear());
    expect(readDraft()).toBeNull();
    expect(result.current.draft).toEqual(EMPTY_DRAFT);
  });
});
