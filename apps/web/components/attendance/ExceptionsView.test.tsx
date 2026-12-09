// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AttendanceExceptionStatus, ScopeType } from '@point/shared';

import {
  ATTENDANCE_PEOPLE,
  HNIN_EXCEPTION_ID,
  MIN_EXCEPTION_ID,
  exceptionPageOf,
  summaryOf,
} from '../../test/attendance-records-fixtures';
import { exceptionOf } from '../../test/attendance-fixtures';
import { LEAVES, PICKABLE } from '../../test/leave-fixtures';
import { TYPES } from '../../test/leave-type-fixtures';
import { IDS } from '../../test/pos-fixtures';
import { renderPos, routeFetch } from '../../test/pos-render';
import { json, problem } from '../../test/render';
import { mockViewport } from '../../test/viewport';

// add-attendance-records task 6.5 (spec "The exceptions board resolves in place" · AD-ATT-03 · owner C8 / C9 / C11 ·
// P5.EXC.01 – 02 · P5.ATR.08): Today and This month with the month's counts, the OPEN rows with the deduct hint,
// Excused with a required reason, Confirmed, Leave from a covering leave or a new one, Void, Undo, the changed flag,
// and no action on a locked row or the caller's own.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/team/attendance',
  useSearchParams: () => new URLSearchParams('view=exceptions'),
}));
const { ExceptionsView } = await import('./ExceptionsView');

const B3 = IDS.B3;
const TODAY_LIST = `GET /api/v1/attendance/exceptions?branch_id=${B3}&from=2026-10-05&to=2026-10-05&status=1&limit=25`;
const MONTH_LIST = `GET /api/v1/attendance/exceptions?branch_id=${B3}&from=2026-10-01&to=2026-10-05&status=1&limit=25`;
const SUMMARY = `GET /api/v1/attendance/summary?month=2026-10&branch_id=${B3}`;
const RESOLVE = `POST /api/v1/attendance/exceptions/${MIN_EXCEPTION_ID}/resolve`;
const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  mockViewport(1280);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const routes = (extra: Parameters<typeof routeFetch>[1] = {}) =>
  routeFetch(fetchMock, {
    [TODAY_LIST]: json(200, exceptionPageOf()),
    [MONTH_LIST]: json(200, exceptionPageOf()),
    [SUMMARY]: json(200, summaryOf()),
    ...extra,
  });
const resolved = () =>
  fetchMock.mock.calls.filter(
    ([url, init]) => init?.method === 'POST' && String(url).endsWith('/resolve'),
  );
const lastBody = () => JSON.parse(String(resolved().at(-1)?.[1]?.body)) as Record<string, unknown>;
const render = (me = ATTENDANCE_PEOPLE.hnin) => renderPos(<ExceptionsView branchId={B3} />, { me });

describe('add-attendance-records · exceptions board', () => {
  it("Scenario: Today's OPEN rows, the deduct hint and the month's counts of Ko Min", async () => {
    routes();
    render();
    await screen.findByTestId(`exception-row-${MIN_EXCEPTION_ID}`);
    expect(screen.getByTestId('exceptions-hint').textContent).toBe(
      'OPEN and CONFIRMED are deducted in payroll',
    );
    expect(screen.getAllByTestId(/^exception-row-/).map((cell) => cell.textContent)).toStrictEqual([
      'Ko Min',
      'Ko Aung',
    ]);
    expect((await screen.findByTestId('exceptions-counts')).textContent).toContain(
      'Late 1 · Left early 0 · Absent 1 · Open 3',
    );
  });

  it('Scenario: This month asks for the whole month up to today', async () => {
    routes();
    render();
    await screen.findByTestId(`exception-row-${MIN_EXCEPTION_ID}`);
    fireEvent.click(screen.getByTestId('exceptions-tab-month'));
    await waitFor(() =>
      expect(fetchMock.mock.calls.map(([url]) => String(url))).toContain(
        MONTH_LIST.replace('GET ', ''),
      ),
    );
  });

  it('Scenario: Ma Hnin excuses Ko Min’s LATE — a reason is required, then the resolution is sent', async () => {
    routes({
      [RESOLVE]: json(
        200,
        exceptionOf({
          status: AttendanceExceptionStatus.EXCUSED,
          resolution_reason: 'Bus broke down',
        }),
      ),
    });
    render();
    fireEvent.click(await screen.findByTestId(`exception-excused-${MIN_EXCEPTION_ID}`));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Excused' }));
    expect(await within(dialog).findByText('Enter a reason.')).toBeTruthy();
    expect(resolved()).toHaveLength(0);
    fireEvent.change(within(dialog).getByLabelText(/^Reason/), {
      target: { value: 'Bus broke down' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Excused' }));
    await waitFor(() => expect(resolved()).toHaveLength(1));
    expect(lastBody()).toStrictEqual({
      status: AttendanceExceptionStatus.EXCUSED,
      reason: 'Bus broke down',
    });
  });

  it('Scenario: Confirmed needs no reason', async () => {
    routes({ [RESOLVE]: json(200, exceptionOf({ status: AttendanceExceptionStatus.CONFIRMED })) });
    render();
    fireEvent.click(await screen.findByTestId(`exception-confirmed-${MIN_EXCEPTION_ID}`));
    await waitFor(() => expect(resolved()).toHaveLength(1));
    expect(lastBody()).toStrictEqual({ status: AttendanceExceptionStatus.CONFIRMED });
  });

  it('Scenario: Void asks for a reason and is destructive', async () => {
    routes({ [RESOLVE]: json(200, exceptionOf({ status: AttendanceExceptionStatus.VOID })) });
    render();
    fireEvent.click(await screen.findByTestId(`exception-void-${MIN_EXCEPTION_ID}`));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.change(within(dialog).getByLabelText(/^Reason/), {
      target: { value: 'Entered twice' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Void' }));
    await waitFor(() => expect(resolved()).toHaveLength(1));
    expect(lastBody()).toStrictEqual({
      status: AttendanceExceptionStatus.VOID,
      reason: 'Entered twice',
    });
  });

  it('Scenario: Leave links a covering leave', async () => {
    const leave = LEAVES.min;
    routes({
      [`GET /api/v1/leaves?employee_id=${exceptionOf().employee.id}&from=2026-10-05&to=2026-10-05&status=1&status=2&limit=25`]:
        json(200, { items: [leave], next_cursor: null, total: null }),
      [RESOLVE]: json(
        200,
        exceptionOf({ status: AttendanceExceptionStatus.LEAVE, leave_id: leave.id }),
      ),
    });
    render();
    fireEvent.click(await screen.findByTestId(`exception-leave-${MIN_EXCEPTION_ID}`));
    fireEvent.click(await screen.findByTestId(`exception-leave-link-${leave.id}`));
    await waitFor(() => expect(resolved()).toHaveLength(1));
    expect(lastBody()).toStrictEqual({
      status: AttendanceExceptionStatus.LEAVE,
      leave_id: leave.id,
    });
  });

  it('Scenario: New leave is offered with leave.create only, and sends the type and the portion', async () => {
    const withLeaveCreate = {
      ...ATTENDANCE_PEOPLE.hnin,
      grants: [
        ...ATTENDANCE_PEOPLE.hnin.grants,
        { code: 'leave.create', scope_type: ScopeType.BRANCHES, branch_ids: [B3] },
      ],
    };
    routes({
      [`GET /api/v1/leaves?employee_id=${exceptionOf().employee.id}&from=2026-10-05&to=2026-10-05&status=1&status=2&limit=25`]:
        json(200, { items: [], next_cursor: null, total: null }),
      'GET /api/v1/leave-types?status=1': json(200, { items: [TYPES.paid, TYPES.sick] }),
      [RESOLVE]: json(200, exceptionOf({ status: AttendanceExceptionStatus.LEAVE })),
    });
    const { unmount } = render();
    fireEvent.click(await screen.findByTestId(`exception-leave-${MIN_EXCEPTION_ID}`));
    await screen.findByTestId('exception-leave-none');
    expect(screen.queryByTestId('exception-leave-new')).toBeNull();
    unmount();
    cleanup();
    render(withLeaveCreate);
    fireEvent.click(await screen.findByTestId(`exception-leave-${MIN_EXCEPTION_ID}`));
    fireEvent.click(await screen.findByTestId('exception-leave-new'));
    fireEvent.click(await screen.findByTestId(`exception-leave-type-${TYPES.sick.id}`));
    fireEvent.click(screen.getByTestId('exception-leave-create'));
    await waitFor(() => expect(resolved()).toHaveLength(1));
    expect(lastBody()).toStrictEqual({
      status: AttendanceExceptionStatus.LEAVE,
      create_leave: { leave_type_id: TYPES.sick.id, day_portion: 1 },
    });
  });

  it('Scenario: Her own row, a locked row and the viewer’s rows have no action; a resolved row shows Undo and the changed flag', async () => {
    const own = { id: HNIN_EXCEPTION_ID, employee: { id: IDS.AUNG, display_name: 'Ko Aung' } };
    routes({
      [TODAY_LIST]: json(
        200,
        exceptionPageOf([
          own,
          { id: MIN_EXCEPTION_ID, locked: true },
          {
            id: '0199a3f2-0000-7000-800d-000000000003',
            status: AttendanceExceptionStatus.EXCUSED,
            changed_after_resolution: true,
          },
        ]),
      ),
    });
    render();
    await screen.findByTestId(`exception-row-${HNIN_EXCEPTION_ID}`);
    expect(screen.queryByTestId(`exception-excused-${HNIN_EXCEPTION_ID}`)).toBeNull();
    expect(screen.queryByTestId(`exception-excused-${MIN_EXCEPTION_ID}`)).toBeNull();
    expect(screen.getByTestId(`exception-locked-${MIN_EXCEPTION_ID}`)).toBeTruthy();
    expect(screen.getByTestId('exception-undo-0199a3f2-0000-7000-800d-000000000003')).toBeTruthy();
    expect(
      screen.getByTestId('exception-changed-0199a3f2-0000-7000-800d-000000000003').textContent,
    ).toBe('Changed after it was resolved');
    cleanup();
    routes();
    render(ATTENDANCE_PEOPLE.viewer);
    await screen.findByTestId(`exception-row-${MIN_EXCEPTION_ID}`);
    expect(screen.queryByTestId(`exception-excused-${MIN_EXCEPTION_ID}`)).toBeNull();
  });

  it('Scenario: A refusal is shown above the list and the row stays', async () => {
    routes({ [RESOLVE]: json(423, problem(423, 'payroll_finalized')) });
    render();
    fireEvent.click(await screen.findByTestId(`exception-confirmed-${MIN_EXCEPTION_ID}`));
    expect(await screen.findByTestId('exceptions-alert')).toBeTruthy();
    expect(screen.getByTestId(`exception-confirmed-${MIN_EXCEPTION_ID}`)).toBeTruthy();
  });
});
