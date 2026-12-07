// @vitest-environment jsdom
import { QueryClient } from '@tanstack/react-query';
import { act, cleanup } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { meOf } from '../../test/pos-fixtures';
import { renderStaff } from '../../test/render';
import { FakeRealtimeClient } from '../realtime/client';
import { RealtimeProvider } from '../realtime/provider';
import { ME_QUERY_KEY } from '../session/use-me';
import { attendanceKeys } from './attendance.keys';
import { useAttendanceRealtime } from './attendance-map';

// add-attendance-clock task 8.2 (AD-RT-01 · ADR-008 · design D10): `attendance.clocked` of the signed-in employee
// invalidates the own clock status and the own attendance lists; another employee's event does nothing.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
}));

const ME = meOf();
const OTHER = '0199a3f2-0000-7000-8003-00000000e005';
const envelope = (employeeId: string, action: string) => ({
  event: 'attendance.clocked',
  at: '2026-10-05T10:12:01+06:30',
  branch_id: '0199a3f2-0000-7000-8001-0000000000b3',
  entity_type: 'attendance_records',
  entity_id: '0199a3f2-0000-7000-800b-000000000001',
  actor_user_id: null,
  data: {
    record_id: '0199a3f2-0000-7000-800b-000000000001',
    employee_id: employeeId,
    action,
    at: '2026-10-05T10:12:00+06:30',
  },
});

function Screen() {
  useAttendanceRealtime();
  return null;
}

afterEach(cleanup);

function setup() {
  const fake = new FakeRealtimeClient();
  const client = new QueryClient();
  client.setQueryData(ME_QUERY_KEY, ME);
  const invalidated: unknown[][] = [];
  vi.spyOn(client, 'invalidateQueries').mockImplementation((filters) => {
    invalidated.push([...(filters?.queryKey ?? [])]);
    return Promise.resolve();
  });
  const view = renderStaff(
    <RealtimeProvider createClient={() => fake}>
      <Screen />
    </RealtimeProvider>,
    { client },
  );
  return { fake, invalidated, view };
}

describe('add-attendance-clock · the attendance realtime map', () => {
  it.each(['in', 'out', 'auto_out', 'manual', 'corrected', 'voided'])(
    'Scenario: %s of the signed-in employee refetches the status and the own lists',
    (action) => {
      const { fake, invalidated } = setup();
      act(() => fake.emit('attendance.clocked', envelope(ME.employee.id, action)));
      expect(invalidated).toStrictEqual([[...attendanceKeys.status], [...attendanceKeys.meAll]]);
    },
  );

  it('Scenario: a colleague’s clock-in, seen by a manager, changes nothing of the own clock', () => {
    const { fake, invalidated } = setup();
    act(() => fake.emit('attendance.clocked', envelope(OTHER, 'in')));
    expect(invalidated).toStrictEqual([]);
  });

  it('Scenario: the prefix reaches every month of My attendance', () => {
    expect(attendanceKeys.meAll).toStrictEqual(
      attendanceKeys.me('2026-10-01', '2026-10-05').slice(0, 2),
    );
  });

  it('Scenario: nothing after unmount', () => {
    const { fake, invalidated, view } = setup();
    view.unmount();
    act(() => fake.emit('attendance.clocked', envelope(ME.employee.id, 'in')));
    expect(invalidated).toStrictEqual([]);
  });
});
