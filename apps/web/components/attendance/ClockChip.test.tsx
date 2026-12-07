// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { recordOf, statusOf } from '../../test/attendance-fixtures';
import { FakeRealtimeClient } from '../../lib/realtime/client';
import { RealtimeProvider } from '../../lib/realtime/provider';
import { IDS } from '../../test/pos-fixtures';
import { renderPos, routeFetch } from '../../test/pos-render';
import { json, problem } from '../../test/render';

// add-attendance-clock task 5.5 (spec "Today shows the clock-in chip" · AD-TODAY-01 item 2): "Clocked in 9:02
// AM · Point 3.0" for an open record of today (it opens Me › Clock in/out), the Clock in button otherwise,
// nothing in manual-only mode.
const push = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/today',
  useSearchParams: () => new URLSearchParams(),
}));
const { ClockChip } = await import('./ClockChip');

const STATUS = 'GET /api/v1/me/attendance/status';
const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  fetchMock.mockReset();
  push.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe('add-attendance-clock · the Today chip', () => {
  it('Scenario: Clocked in — the chip names the time and the branch and opens the clock screen', async () => {
    routeFetch(fetchMock, { [STATUS]: json(200, statusOf({ open_record: recordOf() })) });
    renderPos(<ClockChip />);
    const chip = await screen.findByTestId('clock-chip');
    expect(chip.textContent).toBe('Clocked in 9:02 AM · Point 3.0');
    fireEvent.click(chip);
    expect(push).toHaveBeenCalledWith('/me/clock');
  });

  it('Scenario: Not clocked in — the Clock in button starts the clock-in', async () => {
    routeFetch(fetchMock, { [STATUS]: json(200, statusOf()) });
    renderPos(<ClockChip />);
    const button = await screen.findByTestId('clock-chip-in');
    expect(button.textContent).toBe('Clock in');
    fireEvent.click(button);
    expect(push).toHaveBeenCalledWith('/me/clock?start=1');
  });

  it('Scenario: An open record of an earlier date is not "clocked in today" — the Clock in button', async () => {
    routeFetch(fetchMock, {
      [STATUS]: json(
        200,
        statusOf({
          open_record: recordOf({
            business_date: '2026-10-03',
            clock_in_at: '2026-10-03T10:00:00+06:30',
          }),
        }),
      ),
    });
    renderPos(<ClockChip />);
    expect(await screen.findByTestId('clock-chip-in')).toBeTruthy();
    expect(screen.queryByTestId('clock-chip')).toBeNull();
  });

  it('Scenario: Manual-only mode — neither the chip nor the button', async () => {
    routeFetch(fetchMock, { [STATUS]: json(200, statusOf({ manual_only: true })) });
    const { container } = renderPos(<ClockChip />);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await new Promise((done) => setTimeout(done, 20));
    expect(container.textContent).toBe('');
  });

  it('Scenario: The status cannot be read — the chip stays out of Today’s way', async () => {
    routeFetch(fetchMock, { [STATUS]: json(500, problem(500, 'internal_error')) });
    const { container } = renderPos(<ClockChip />);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await new Promise((done) => setTimeout(done, 20));
    expect(container.textContent).toBe('');
  });

  it('Scenario: an `attendance.clocked` of Ko Aung loads the status again — Clocked in appears without a reload', async () => {
    let open = false;
    routeFetch(fetchMock, {
      [STATUS]: () => json(200, statusOf({ open_record: open ? recordOf() : null })),
    });
    const fake = new FakeRealtimeClient();
    renderPos(
      <RealtimeProvider createClient={() => fake}>
        <ClockChip />
      </RealtimeProvider>,
    );
    await screen.findByTestId('clock-chip-in');
    open = true;
    act(() =>
      fake.emit('attendance.clocked', {
        event: 'attendance.clocked',
        at: '2026-10-05T09:02:01+06:30',
        branch_id: IDS.B3,
        entity_type: 'attendance_records',
        entity_id: recordOf().id,
        actor_user_id: null,
        data: {
          record_id: recordOf().id,
          employee_id: IDS.AUNG,
          action: 'in',
          at: '2026-10-05T09:02:00+06:30',
        },
      }),
    );
    await waitFor(() =>
      expect(screen.getByTestId('clock-chip').textContent).toBe('Clocked in 9:02 AM · Point 3.0'),
    );
  });
});
