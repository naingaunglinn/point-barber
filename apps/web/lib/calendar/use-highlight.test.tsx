// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HIGHLIGHT_MS, isOtherActor, useHighlight } from './use-highlight';

// add-booking-calendar-views task 4.2 — spec "Calendar highlights other people's changes …" (AD-RT-02): a marked
// booking stays marked for 2,000 ms; the viewer's own change is not marked; a website booking (no actor) is.
const BOOKING = '0199a3f2-0000-7000-8020-000000000001';
const OTHER = '0199a3f2-0000-7000-8020-000000000002';
const KO_MIN = '0199a3f2-0000-7000-8004-00000000e005';
const MA_HNIN = '0199a3f2-0000-7000-8004-00000000e002';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('useHighlight', () => {
  it('a marked booking is marked for 2,000 ms and then not', () => {
    const { result } = renderHook(() => useHighlight());
    act(() => result.current.mark(BOOKING));
    expect(result.current.marked.has(BOOKING)).toBe(true);
    act(() => vi.advanceTimersByTime(HIGHLIGHT_MS - 1));
    expect(result.current.marked.has(BOOKING)).toBe(true);
    act(() => vi.advanceTimersByTime(1));
    expect(result.current.marked.has(BOOKING)).toBe(false);
    expect(HIGHLIGHT_MS).toBe(2000);
  });

  it('a newer change restarts the time, and two bookings run on their own clocks', () => {
    const { result } = renderHook(() => useHighlight());
    act(() => result.current.mark(BOOKING));
    act(() => vi.advanceTimersByTime(1500));
    act(() => result.current.mark(OTHER));
    act(() => result.current.mark(BOOKING));
    act(() => vi.advanceTimersByTime(1500));
    expect([...result.current.marked].sort()).toStrictEqual([BOOKING, OTHER].sort());
    act(() => vi.advanceTimersByTime(500));
    expect(result.current.marked.has(OTHER)).toBe(false);
    act(() => vi.advanceTimersByTime(500));
    expect(result.current.marked.size).toBe(0);
  });

  it('leaves no timer behind after unmount', () => {
    const { result, unmount } = renderHook(() => useHighlight());
    act(() => result.current.mark(BOOKING));
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('isOtherActor', () => {
  it('Scenario: Ko Min books himself — Ma Hnin sees it marked, Ko Min does not', () => {
    expect(isOtherActor(KO_MIN, MA_HNIN)).toBe(true);
    expect(isOtherActor(KO_MIN, KO_MIN)).toBe(false);
  });

  it('Scenario: A website booking has no staff actor — it counts as another actor', () => {
    expect(isOtherActor(null, MA_HNIN)).toBe(true);
  });
});
