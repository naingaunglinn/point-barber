// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { recordOf } from '../../../../../test/attendance-fixtures';
import {
  ATTENDANCE_PEOPLE,
  AUNG,
  AUNG_RECORD_ID,
  MIN_RECORD_ID,
  evidenceOf,
  minRecordOf,
  recordPageOf,
  todayOf,
} from '../../../../../test/attendance-records-fixtures';
import { PICKABLE } from '../../../../../test/leave-fixtures';
import { IDS } from '../../../../../test/pos-fixtures';
import { renderPos, routeFetch } from '../../../../../test/pos-render';
import { json, problem } from '../../../../../test/render';
import { mockViewport } from '../../../../../test/viewport';

// add-attendance-records tasks 6.3 – 6.4 (spec "The record drawer offers the actions the caller may take" ·
// "Add attendance shows the evidence beside the form" · AD-ATT-04 · AD-DET-03 · AD-RSN-02 · owner AR-S2 = A ·
// design D10): the drawer's actions by state and code, the reason dialogs, the lock banner after a 423, and the
// Add attendance form with the evidence of the day. Today and the Records list are in
// team-attendance-screen.test.tsx.
const search = vi.hoisted(() => ({ query: '' }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/team/attendance',
  useSearchParams: () => new URLSearchParams(search.query),
}));
const { TeamAttendanceScreen } = await import('./team-attendance-screen');

const B3 = IDS.B3;
const TODAY = `GET /api/v1/attendance/today?branch_id=${B3}`;
const LIST = `GET /api/v1/attendance/records?branch_id=${B3}&limit=25`;
const PICK = `GET /api/v1/employees/pickable?date=2026-10-05&branch_id=${B3}`;
const RECORD = (id: string) => `GET /api/v1/attendance/records/${id}`;
const EVIDENCE = (id: string) =>
  `GET /api/v1/attendance/evidence?employee_id=${id}&date=2026-10-05`;
const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  search.query = '';
  window.history.replaceState(null, '', '/team/attendance');
  mockViewport(1280);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const writes = () =>
  fetchMock.mock.calls.filter(([, init]) => init?.method !== undefined && init.method !== 'GET');
const bodyOf = (method: string, suffix: string) => {
  const call = fetchMock.mock.calls.find(
    ([url, init]) => init?.method === method && String(url).endsWith(suffix),
  );
  return JSON.parse(String(call?.[1]?.body)) as Record<string, unknown>;
};
const dialogButton = async (name: string) =>
  within(await screen.findByRole('alertdialog')).getByRole('button', { name });

describe('add-attendance-records · Team › Attendance · Add attendance — who may', () => {
  it('Scenario: Add attendance is for a holder of attendance.create only', async () => {
    routeFetch(fetchMock, { [TODAY]: json(200, todayOf()) });
    const { unmount } = renderPos(<TeamAttendanceScreen />, { me: ATTENDANCE_PEOPLE.viewer });
    await screen.findByTestId(`today-row-${AUNG.id}`);
    expect(screen.queryByTestId('attendance-add')).toBeNull();
    unmount();
    renderPos(<TeamAttendanceScreen />, { me: ATTENDANCE_PEOPLE.hnin });
    expect(await screen.findByTestId('attendance-add')).toBeTruthy();
  });
});

describe('add-attendance-records · Team › Attendance · The record drawer actions', () => {
  const routes = (extra: Parameters<typeof routeFetch>[1] = {}) =>
    routeFetch(fetchMock, {
      [LIST]: json(200, recordPageOf()),
      [PICK]: json(200, { items: PICKABLE }),
      ...extra,
    });
  const openRecords = async (me = ATTENDANCE_PEOPLE.hnin) => {
    search.query = 'view=records';
    renderPos(<TeamAttendanceScreen />, { me });
    fireEvent.click(await screen.findByTestId('attendance-view-records'));
    await screen.findByTestId(`record-row-${MIN_RECORD_ID}`);
  };

  it("Scenario: Ko Min's open record — Clock out and Void, no Correct", async () => {
    routes({ [RECORD(MIN_RECORD_ID)]: json(200, minRecordOf()) });
    await openRecords();
    fireEvent.click(screen.getByTestId(`record-row-${MIN_RECORD_ID}`));
    const actions = await screen.findByTestId('record-actions');
    expect(
      within(actions)
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toStrictEqual(['Clock out', 'Void']);
    expect(screen.getByTestId('record-summary').textContent).toContain('Late');
  });

  it('Scenario: A closed record offers Correct and Void; a voided one and the caller’s own offer nothing', async () => {
    const closed = minRecordOf({ clock_out_at: '2026-10-05T20:00:00+06:30', worked_minutes: 588 });
    routes({
      [RECORD(MIN_RECORD_ID)]: json(200, closed),
      [RECORD(AUNG_RECORD_ID)]: json(200, recordOf({ id: AUNG_RECORD_ID })),
    });
    await openRecords();
    fireEvent.click(screen.getByTestId(`record-row-${MIN_RECORD_ID}`));
    const actions = await screen.findByTestId('record-actions');
    expect(
      within(actions)
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toStrictEqual(['Correct', 'Void']);
    cleanup();
    routes({ [RECORD(AUNG_RECORD_ID)]: json(200, recordOf({ id: AUNG_RECORD_ID })) });
    await openRecords();
    fireEvent.click(screen.getByTestId(`record-row-${AUNG_RECORD_ID}`));
    await screen.findByTestId('record-summary');
    expect(screen.queryByTestId('record-actions')).toBeNull();
  });

  it('Scenario: The attendance viewer sees the record and no action', async () => {
    routes({ [RECORD(MIN_RECORD_ID)]: json(200, minRecordOf()) });
    await openRecords(ATTENDANCE_PEOPLE.viewer);
    fireEvent.click(screen.getByTestId(`record-row-${MIN_RECORD_ID}`));
    await screen.findByTestId('record-summary');
    expect(screen.queryByTestId('record-actions')).toBeNull();
  });

  it('Scenario: Void needs a reason, then voids and sends it', async () => {
    routes({
      [RECORD(MIN_RECORD_ID)]: json(200, minRecordOf()),
      [`POST /api/v1/attendance/records/${MIN_RECORD_ID}/void`]: json(
        200,
        minRecordOf({ voided_at: '2026-10-05T10:40:00+06:30' }),
      ),
    });
    await openRecords();
    fireEvent.click(screen.getByTestId(`record-row-${MIN_RECORD_ID}`));
    fireEvent.click(await screen.findByTestId('record-void-action'));
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog.textContent).toContain(
      'Void this record? It stays in the history and no longer counts.',
    );
    fireEvent.click(await dialogButton('Void'));
    expect(await within(dialog).findByText('Enter a reason.')).toBeTruthy();
    expect(writes()).toHaveLength(0);
    fireEvent.change(within(dialog).getByLabelText(/^Reason/), { target: { value: 'Wrong day' } });
    fireEvent.click(await dialogButton('Void'));
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(bodyOf('POST', '/void')).toStrictEqual({ void_reason: 'Wrong day' });
  });

  it('Scenario: A correction sends the changed time, the reason and the updated_at it read', async () => {
    const closed = minRecordOf({ clock_out_at: '2026-10-05T20:00:00+06:30', worked_minutes: 588 });
    routes({
      [RECORD(MIN_RECORD_ID)]: json(200, closed),
      [`PATCH /api/v1/attendance/records/${MIN_RECORD_ID}`]: json(200, closed),
    });
    await openRecords();
    fireEvent.click(screen.getByTestId(`record-row-${MIN_RECORD_ID}`));
    fireEvent.click(await screen.findByTestId('record-correct-action'));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByTestId('attendance-correct-in-time'));
    fireEvent.click(await screen.findByTestId('attendance-correct-in-time-10:00'));
    fireEvent.change(within(dialog).getByLabelText(/^Reason/), {
      target: { value: 'Clocked late' },
    });
    fireEvent.click(await dialogButton('Correct'));
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(bodyOf('PATCH', MIN_RECORD_ID)).toStrictEqual({
      clock_in_at: '2026-10-05T10:00:00+06:30',
      correction_reason: 'Clocked late',
      expected_updated_at: '2026-10-05T10:12:00.456+06:30',
    });
  });

  it('Scenario: A write inside a finalized period answers 423 — the lock banner with the period replaces the actions', async () => {
    routes({
      [RECORD(MIN_RECORD_ID)]: json(200, minRecordOf()),
      [`POST /api/v1/attendance/records/${MIN_RECORD_ID}/void`]: json(
        423,
        problem(423, 'payroll_finalized', {
          context: { period: { start: '2026-09-01', end: '2026-09-30' } },
        }),
      ),
    });
    await openRecords();
    fireEvent.click(screen.getByTestId(`record-row-${MIN_RECORD_ID}`));
    fireEvent.click(await screen.findByTestId('record-void-action'));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.change(within(dialog).getByLabelText(/^Reason/), { target: { value: 'Wrong day' } });
    fireEvent.click(await dialogButton('Void'));
    const banner = await screen.findByText(
      'Payroll for 01/Sep/2026 – 30/Sep/2026 is finalized — this record is read-only.',
    );
    expect(banner).toBeTruthy();
    expect(screen.queryByTestId('record-actions')).toBeNull();
  });
});

describe('add-attendance-records · Team › Attendance · Add attendance', () => {
  const routes = (extra: Parameters<typeof routeFetch>[1] = {}) =>
    routeFetch(fetchMock, {
      [TODAY]: json(200, todayOf()),
      [PICK]: json(200, { items: PICKABLE }),
      ...extra,
    });

  it('Scenario: Ma Hnin enters Ko Min — the evidence is refetched for him, the entry is sent in Myanmar time', async () => {
    const minId = PICKABLE.find((person) => person.display_name === 'Ko Min')?.id ?? '';
    routes({
      [EVIDENCE(minId)]: json(200, evidenceOf(2)),
      'POST /api/v1/attendance/records': json(
        201,
        minRecordOf({ warnings: [{ code: 'late', params: { minutes: 5 } }] }),
      ),
    });
    renderPos(<TeamAttendanceScreen />, { me: ATTENDANCE_PEOPLE.hnin });
    fireEvent.click(await screen.findByTestId('attendance-add'));
    const form = await screen.findByTestId('add-attendance-form');
    expect(within(form).getByText('Their visits that day')).toBeTruthy();
    fireEvent.click(await within(form).findByTestId(`add-employee-${minId}`));
    expect(await screen.findByTestId('add-evidence-visits')).toBeTruthy();
    expect(screen.getByTestId('add-evidence-visits').querySelectorAll('li')).toHaveLength(2);
    fireEvent.click(within(form).getByTestId('add-clock-in'));
    fireEvent.click(await screen.findByTestId('add-clock-in-10:05'));
    fireEvent.click(within(form).getByTestId('add-reason-phone'));
    fireEvent.click(screen.getByTestId('add-attendance-submit'));
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(bodyOf('POST', '/attendance/records')).toStrictEqual({
      employee_id: minId,
      branch_id: B3,
      clock_in_at: '2026-10-05T10:05:00+06:30',
      manual_reason: 1,
    });
    expect((await screen.findByTestId('add-attendance-warnings')).textContent).toContain(
      'Late 5 min',
    );
  });

  it('Scenario: A Saturday entry that voids the ABSENT exception shows the absent_voided warning', async () => {
    const minId = PICKABLE.find((person) => person.display_name === 'Ko Min')?.id ?? '';
    routes({
      [EVIDENCE(minId)]: json(200, evidenceOf(2)),
      'POST /api/v1/attendance/records': json(
        201,
        minRecordOf({
          warnings: [{ code: 'absent_voided' }, { code: 'late', params: { minutes: 5 } }],
        }),
      ),
    });
    renderPos(<TeamAttendanceScreen />, { me: ATTENDANCE_PEOPLE.hnin });
    fireEvent.click(await screen.findByTestId('attendance-add'));
    const form = await screen.findByTestId('add-attendance-form');
    fireEvent.click(await within(form).findByTestId(`add-employee-${minId}`));
    fireEvent.click(within(form).getByTestId('add-clock-in'));
    fireEvent.click(await screen.findByTestId('add-clock-in-10:05'));
    fireEvent.click(within(form).getByTestId('add-reason-phone'));
    fireEvent.click(screen.getByTestId('add-attendance-submit'));
    const shown = await screen.findByTestId('add-attendance-warnings');
    expect(shown.textContent).toContain('The absence recorded for that day was voided.');
    expect(shown.querySelectorAll('li')).toHaveLength(2);
  });

  it('Scenario: Other needs a note, and nothing is sent until the form is complete', async () => {
    routes();
    renderPos(<TeamAttendanceScreen />, { me: ATTENDANCE_PEOPLE.hnin });
    fireEvent.click(await screen.findByTestId('attendance-add'));
    const form = await screen.findByTestId('add-attendance-form');
    fireEvent.click(within(form).getByTestId('add-reason-other'));
    fireEvent.click(screen.getByTestId('add-attendance-submit'));
    expect(await within(form).findAllByText('Enter a reason.')).toHaveLength(1);
    expect(within(form).getAllByText('This field is required.').length).toBeGreaterThanOrEqual(2);
    expect(writes()).toHaveLength(0);
  });
});
