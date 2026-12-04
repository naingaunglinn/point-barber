// @vitest-environment jsdom
import { QueryClient } from '@tanstack/react-query';
import { act, cleanup } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { renderStaff } from '../../test/render';
import { FakeRealtimeClient } from '../realtime/client';
import { RealtimeProvider } from '../realtime/provider';
import type { RealtimeMap } from '../realtime/hub';
import { useRealtime } from '../realtime/use-realtime';
import { MY_SCHEDULE_REALTIME_MAP, ROSTER_REALTIME_MAP } from './schedule-map';
import { scheduleKeys } from './schedule.keys';

// add-schedule-roster task 5.8 (part B2) — the `schedule.changed` maps of *Team › Schedule* and *My schedule*
// (AD-SCH-02 · AD-RT-01 · AD-PERF-03 · Part 2 §13 · API-RT-03), with #6's `FakeRealtimeClient`: the branch-room
// copy loads the week and the conflicts panel again once; the user-room copy (envelope `branch_id` null) loads
// the caller's own read; nothing runs after unmount; the safety net names the same keys.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
}));

const B3 = '0199a3f2-0000-7000-8001-0000000000b3';
const KO_AUNG = '0199a3f2-0000-7000-8003-00000000e004';
const envelope = (event: string, branchId: string | null, data: Record<string, unknown> = {}) => ({
  event,
  at: '2026-10-05T10:05:00+06:30',
  branch_id: branchId,
  entity_type: 'employees',
  entity_id: KO_AUNG,
  actor_user_id: null,
  data: { employee_id: KO_AUNG, dates: ['2026-10-09', '2026-10-09'], ...data },
});

function Host({ map }: Readonly<{ map: RealtimeMap }>) {
  useRealtime(map);
  return null;
}

afterEach(cleanup);

function setup(map: RealtimeMap) {
  const fake = new FakeRealtimeClient();
  const client = new QueryClient();
  const invalidated: unknown[][] = [];
  vi.spyOn(client, 'invalidateQueries').mockImplementation((filters) => {
    invalidated.push([...(filters?.queryKey ?? [])]);
    return Promise.resolve();
  });
  const view = renderStaff(
    <RealtimeProvider createClient={() => fake}>
      <Host map={map} />
    </RealtimeProvider>,
    { client },
  );
  return { fake, invalidated, view };
}

describe('add-schedule-roster · scheduling · The roster map of schedule.changed', () => {
  it('Scenario: The branch copy loads the week read and the conflicts panel once each', () => {
    const { fake, invalidated } = setup(ROSTER_REALTIME_MAP);
    act(() => fake.emit('schedule.changed', envelope('schedule.changed', B3)));
    expect(invalidated).toStrictEqual([
      [...scheduleKeys.rosterAll],
      [...scheduleKeys.conflictsAll],
    ]);
  });

  it('Scenario: The user-room copy (branch null) loads the roster read, not the panel', () => {
    const { fake, invalidated } = setup(ROSTER_REALTIME_MAP);
    act(() => fake.emit('schedule.changed', envelope('schedule.changed', null)));
    expect(invalidated).toStrictEqual([[...scheduleKeys.rosterAll]]);
  });

  it('Scenario: Another event name loads nothing', () => {
    const { fake, invalidated } = setup(ROSTER_REALTIME_MAP);
    act(() => fake.emit('leave.requested', envelope('leave.requested', B3)));
    expect(invalidated).toStrictEqual([]);
  });

  it('Scenario: After unmount an event loads nothing', () => {
    const { fake, invalidated, view } = setup(ROSTER_REALTIME_MAP);
    view.unmount();
    act(() => fake.emit('schedule.changed', envelope('schedule.changed', B3)));
    expect(invalidated).toStrictEqual([]);
  });

  it('Scenario: The safety net names the roster and the panel', () => {
    expect(ROSTER_REALTIME_MAP.safetyNet).toStrictEqual([
      scheduleKeys.rosterAll,
      scheduleKeys.conflictsAll,
    ]);
  });
});

describe('add-schedule-roster · scheduling · The My schedule map of schedule.changed', () => {
  it('Scenario: The user-room copy (branch null) loads the caller’s own read once', () => {
    const { fake, invalidated } = setup(MY_SCHEDULE_REALTIME_MAP);
    act(() => fake.emit('schedule.changed', envelope('schedule.changed', null)));
    expect(invalidated).toStrictEqual([[...scheduleKeys.mineAll]]);
  });

  it('Scenario: The branch copy is another person’s change — nothing is loaded', () => {
    const { fake, invalidated } = setup(MY_SCHEDULE_REALTIME_MAP);
    act(() => fake.emit('schedule.changed', envelope('schedule.changed', B3)));
    expect(invalidated).toStrictEqual([]);
  });

  it('Scenario: After unmount an event loads nothing; the safety net names the own read', () => {
    const { fake, invalidated, view } = setup(MY_SCHEDULE_REALTIME_MAP);
    view.unmount();
    act(() => fake.emit('schedule.changed', envelope('schedule.changed', null)));
    expect(invalidated).toStrictEqual([]);
    expect(MY_SCHEDULE_REALTIME_MAP.safetyNet).toStrictEqual([scheduleKeys.mineAll]);
  });
});
