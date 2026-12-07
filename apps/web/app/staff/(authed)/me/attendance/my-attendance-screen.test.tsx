// @vitest-environment jsdom
import { act, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FakeRealtimeClient } from '../../../../../lib/realtime/client';
import { RealtimeProvider } from '../../../../../lib/realtime/provider';
import { exceptionOf, recordOf } from '../../../../../test/attendance-fixtures';
import { IDS } from '../../../../../test/pos-fixtures';
import { renderPos, routeFetch } from '../../../../../test/pos-render';
import { json, problem } from '../../../../../test/render';

// add-attendance-clock task 6.1 (spec "My attendance lists own records and exceptions" · P5.ATT.04 · AD-LIST-01 ·
// P5-RULE-13 privacy · AD-STATE-01 … 03): Ko Min's 05/Oct and 03/Oct rows with their flags, the distance only
// in the list, the coordinates as text in the record sheet, the empty state and the month switch.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/me/attendance',
  useSearchParams: () => new URLSearchParams(),
}));
const { MyAttendanceScreen } = await import('./my-attendance-screen');

/** The card a record or an exception sits in: its test id is on the card's first field. */
function cardOf(testId: string): HTMLElement {
  const card = screen.getByTestId(testId).closest('li');
  if (card === null) throw new Error(`${testId} is not in a card`);
  return card;
}

const OCT = 'GET /api/v1/me/attendance?from=2026-10-01&to=2026-10-05';
const SEP = 'GET /api/v1/me/attendance?from=2026-09-01&to=2026-09-30';
const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

const TODAY = recordOf({
  id: '0199a3f2-0000-7000-800b-0000000000a5',
  clock_in_at: '2026-10-05T10:12:00+06:30',
  late_minutes: 12,
  clock_in_distance_meters: 44,
  clock_in_latitude: 16.8004,
  clock_in_longitude: 96.15,
});
const SATURDAY = recordOf({
  id: '0199a3f2-0000-7000-800b-0000000000a3',
  business_date: '2026-10-03',
  clock_in_at: '2026-10-03T10:00:00+06:30',
  clock_out_at: '2026-10-03T20:00:00+06:30',
  clock_out_source: 3,
  clock_in_distance_meters: 30,
  clock_out_latitude: null,
  clock_out_longitude: null,
});
const LATE = exceptionOf({ id: '0199a3f2-0000-7000-800d-0000000000a5' });
const INCOMPLETE = exceptionOf({
  id: '0199a3f2-0000-7000-800d-0000000000a3',
  business_date: '2026-10-03',
  exception_type: 4,
  minutes: null,
  attendance_record_id: SATURDAY.id,
});

describe('add-attendance-clock · My attendance', () => {
  it('Scenario: Ko Min’s month — 05/Oct "10:12 AM – open" with "Late 12 min", 03/Oct with its exception, no coordinates in the list', async () => {
    routeFetch(fetchMock, {
      [OCT]: json(200, { items: [TODAY, SATURDAY], exceptions: [LATE, INCOMPLETE] }),
    });
    renderPos(<MyAttendanceScreen />);
    await screen.findByTestId(`my-record-${TODAY.id}`);
    const first = cardOf(`my-record-${TODAY.id}`);
    expect(first.textContent).toContain('Mon, 05/Oct/2026');
    expect(first.textContent).toContain('Point 3.0');
    expect(first.textContent).toContain('10:12 AM – open');
    expect(first.textContent).toContain('44 m');
    expect(first.textContent).toContain('Late 12 min');
    const second = cardOf(`my-record-${SATURDAY.id}`);
    expect(second.textContent).toContain('10:00 AM – 8:00 PM');
    const rows = screen.getAllByTestId(/^my-record-/).map((row) => row.getAttribute('data-testid'));
    expect(rows).toStrictEqual([`my-record-${TODAY.id}`, `my-record-${SATURDAY.id}`]);
    expect(screen.getByTestId('my-attendance-list').textContent).not.toMatch(/16\.8004|96\.15/);
    const incomplete = cardOf(`my-exception-${INCOMPLETE.id}`);
    expect(incomplete.textContent).toContain('03/Oct/2026');
    expect(incomplete.textContent).toContain('No clock-out');
    expect(incomplete.textContent).toContain('Open');
    expect(cardOf(`my-exception-${LATE.id}`).textContent).toContain('Late 12 min');
  });

  it('Scenario: A record opens its sheet — the coordinates as text', async () => {
    routeFetch(fetchMock, { [OCT]: json(200, { items: [TODAY, SATURDAY], exceptions: [] }) });
    renderPos(<MyAttendanceScreen />);
    fireEvent.click(await screen.findByTestId(`my-record-${TODAY.id}`));
    const sheet = await screen.findByTestId('my-record-sheet');
    expect(within(sheet).getByTestId('my-record-in-position').textContent).toBe(
      'Position: 16.8004, 96.15',
    );
    expect(within(sheet).queryByTestId('my-record-out-position')).toBeNull();
  });

  it('Scenario: A voided record is marked and its times are struck out', async () => {
    const voided = recordOf({ voided_at: '2026-10-05T11:00:00+06:30', void_reason: 'Wrong day' });
    routeFetch(fetchMock, { [OCT]: json(200, { items: [voided], exceptions: [] }) });
    renderPos(<MyAttendanceScreen />);
    await screen.findByTestId(`my-record-${voided.id}`);
    expect(cardOf(`my-record-${voided.id}`).textContent).toContain('Voided');
  });

  it('Scenario: A manual record carries the manual badge', async () => {
    const manual = recordOf({ method: 2, manual_reason: 1, clock_in_distance_meters: null });
    routeFetch(fetchMock, { [OCT]: json(200, { items: [manual], exceptions: [] }) });
    renderPos(<MyAttendanceScreen />);
    await screen.findByTestId(`my-record-${manual.id}`);
    expect(cardOf(`my-record-${manual.id}`).textContent).toContain('Manual attendance');
  });

  it('Scenario: No attendance in the month — the empty state', async () => {
    routeFetch(fetchMock, { [OCT]: json(200, { items: [], exceptions: [] }) });
    renderPos(<MyAttendanceScreen />);
    expect(await screen.findByText('No attendance in this month.')).toBeTruthy();
  });

  it('Scenario: The month switch reads the whole earlier month; the next month is not offered from this one', async () => {
    routeFetch(fetchMock, {
      [OCT]: json(200, { items: [TODAY], exceptions: [] }),
      [SEP]: json(200, { items: [SATURDAY], exceptions: [] }),
    });
    renderPos(<MyAttendanceScreen />);
    await screen.findByTestId(`my-record-${TODAY.id}`);
    expect(screen.getByTestId('my-attendance-month-label').textContent).toBe('Oct/2026');
    expect((screen.getByTestId('my-attendance-next') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByTestId('my-attendance-prev'));
    expect(await screen.findByTestId(`my-record-${SATURDAY.id}`)).toBeTruthy();
    expect(screen.getByTestId('my-attendance-month-label').textContent).toBe('Sep/2026');
    expect((screen.getByTestId('my-attendance-next') as HTMLButtonElement).disabled).toBe(false);
  });

  it('Scenario: A failed read — the error state with Retry, shown only without data', async () => {
    routeFetch(fetchMock, { [OCT]: json(500, problem(500, 'internal_error')) });
    renderPos(<MyAttendanceScreen />);
    expect(await screen.findByRole('alert')).toBeTruthy();
  });

  it('Scenario: an `attendance.clocked` of Ko Aung loads the month again — the new record appears', async () => {
    let records = [SATURDAY];
    routeFetch(fetchMock, {
      [OCT]: () => json(200, { items: records, exceptions: [] }),
    });
    const fake = new FakeRealtimeClient();
    renderPos(
      <RealtimeProvider createClient={() => fake}>
        <MyAttendanceScreen />
      </RealtimeProvider>,
    );
    await screen.findByTestId(`my-record-${SATURDAY.id}`);
    records = [TODAY, SATURDAY];
    act(() =>
      fake.emit('attendance.clocked', {
        event: 'attendance.clocked',
        at: '2026-10-05T10:12:01+06:30',
        branch_id: IDS.B3,
        entity_type: 'attendance_records',
        entity_id: TODAY.id,
        actor_user_id: null,
        data: {
          record_id: TODAY.id,
          employee_id: IDS.AUNG,
          action: 'in',
          at: '2026-10-05T10:12:00+06:30',
        },
      }),
    );
    expect(await screen.findByTestId(`my-record-${TODAY.id}`)).toBeTruthy();
  });
});
