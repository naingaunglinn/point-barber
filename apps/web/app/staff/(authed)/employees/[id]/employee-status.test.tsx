// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { EmployeeStatus, UserStatus } from '@point/shared';
import { toast } from '@point/ui';

import { SUMMARIES } from '../../../../../test/branch-fixtures';
import {
  EMPLOYEE_IDS,
  PEOPLE,
  assignmentOf,
  employeeOf,
} from '../../../../../test/employee-fixtures';
import { renderPos, routeFetch } from '../../../../../test/pos-render';
import { json, problem } from '../../../../../test/render';

// add-employee-management tasks 10.4 / 10.5 — "Status changes ask first, show the consequence and then list the
// future bookings" (AD-EMP-03 · AD-RSN-01 · AD-CONF-02 · AD-PERM-02 · P1.EMP.05 · D-BKG-19): the three leaving
// actions behind ⋮ and *Re-activate* as a button, the dialog with *Last day*, the consequence and the optional
// note, Ko Aung's five later bookings after Resign, `last_admin` inside the dialog, and nothing for a caller
// without `employee.delete` for the employee.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/employees/x',
  useSearchParams: () => new URLSearchParams(),
}));
const { EmployeeScreen } = await import('./employee-screen');

const AUNG = employeeOf();
const NAING = employeeOf({
  id: EMPLOYEE_IDS.E009,
  employee_code: 'E009',
  name_mm: 'ကိုနိုင်',
  name_en: 'Ko Naing',
  status: EmployeeStatus.INACTIVE,
  user: { ...AUNG.user, id: '0199a3f2-0000-7000-8002-00000000e009', status: UserStatus.DISABLED },
  branches: [assignmentOf(SUMMARIES.B3, { to: '2026-09-30' })],
});
const HTET = employeeOf({
  id: EMPLOYEE_IDS.E006,
  employee_code: 'E006',
  name_en: 'Ko Htet',
  branches: [assignmentOf(SUMMARIES.B1)],
});

const booking = (n: number, startsAt: string, customer: string) => ({
  id: `0199a3f2-0000-7000-800e-00000000000${n}`,
  starts_at: startsAt,
  customer_name: customer,
});
const FIVE = [
  booking(1, '2026-10-08T10:00:00+06:30', 'Ma Su'),
  booking(2, '2026-10-08T14:00:00+06:30', 'Ko Phyo'),
  booking(3, '2026-10-09T12:30:00+06:30', 'Ma Su'),
  booking(4, '2026-10-09T13:00:00+06:30', 'Ko Phyo'),
  booking(5, '2026-10-12T14:00:00+06:30', 'Ma Su'),
];

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** The detail route answers what the last status change left. */
function stateful(start: ReturnType<typeof employeeOf>, status: number, answer: Response) {
  let stored = start;
  routeFetch(fetchMock, {
    [`GET /api/v1/employees/${start.id}`]: () => json(200, stored),
    [`GET /api/v1/employees/${start.id}/branches`]: json(200, { items: start.branches }),
    [`POST /api/v1/employees/${start.id}/status`]: () => {
      stored = { ...start, status: status as typeof start.status };
      return answer.clone();
    },
  });
}
const sentBody = () => {
  const call = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST');
  return JSON.parse(String(call?.[1]?.body)) as unknown;
};
const posts = () => fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST');
const menu = () =>
  fireEvent.pointerDown(
    within(document.querySelector('[data-slot="page-actions"]') as HTMLElement).getByRole('button'),
    { button: 0, pointerType: 'mouse' },
  );

describe('The header actions of a status change', () => {
  it('Scenario: an ACTIVE employee — the ⋮ lists Deactivate, Resign and Terminate for U Kyaw Zin', async () => {
    stateful(AUNG, 2, json(200, { ...AUNG, warnings: [] }));
    renderPos(<EmployeeScreen id={AUNG.id} />, { me: PEOPLE.kyawZin });
    await screen.findByTestId('employee-header');
    menu();
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toStrictEqual([
      'Deactivate',
      'Resign',
      'Terminate',
    ]);
    expect(screen.queryByTestId('employee-reactivate')).toBeNull();
  });

  it('Scenario: Without the code — Ma Hnin (seed Manager) sees no ⋮ menu with leaving actions and no Re-activate', async () => {
    stateful(AUNG, 2, json(200, { ...AUNG, warnings: [] }));
    renderPos(<EmployeeScreen id={AUNG.id} />, { me: PEOPLE.hnin });
    await screen.findByTestId('employee-header');
    expect(document.querySelector('[data-slot="page-actions"]')).toBeNull();
  });

  it('a "Staff editor" of B3 may leave Ko Aung (B3) but is offered nothing for Ko Htet (B1)', async () => {
    stateful(AUNG, 2, json(200, { ...AUNG, warnings: [] }));
    routeFetch(fetchMock, {
      [`GET /api/v1/employees/${HTET.id}`]: json(200, HTET),
      [`GET /api/v1/employees/${HTET.id}/branches`]: json(200, { items: HTET.branches }),
    });
    renderPos(<EmployeeScreen id={HTET.id} />, { me: PEOPLE.editor });
    await screen.findByTestId('employee-header');
    expect(document.querySelector('[data-slot="page-actions"]')).toBeNull();
  });

  it('Scenario: Re-activation — Ko Naing has a visible Re-activate button; it acts at once, the badge becomes Active and the toast is shown', async () => {
    const toastSuccess = vi.spyOn(toast, 'success');
    stateful(
      NAING,
      EmployeeStatus.ACTIVE,
      json(200, { ...NAING, status: EmployeeStatus.ACTIVE, warnings: [] }),
    );
    renderPos(<EmployeeScreen id={NAING.id} />, { me: PEOPLE.kyawZin });
    await screen.findByTestId('employee-header');
    expect(within(screen.getByTestId('employee-status-badge')).getByText('Inactive')).toBeTruthy();
    fireEvent.click(screen.getByTestId('employee-reactivate'));
    await waitFor(() =>
      expect(within(screen.getByTestId('employee-status-badge')).getByText('Active')).toBeTruthy(),
    );
    expect(sentBody()).toStrictEqual({ status: EmployeeStatus.ACTIVE });
    expect(toastSuccess).toHaveBeenCalledWith('Employee re-activated');
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });
});

describe('The leaving dialog', () => {
  async function openResign() {
    renderPos(<EmployeeScreen id={AUNG.id} />, { me: PEOPLE.kyawZin });
    await screen.findByTestId('employee-header');
    menu();
    fireEvent.click(screen.getByTestId('employee-status-resign'));
    return await screen.findByRole('alertdialog', { name: 'Resign' });
  }

  it('shows Last day (today), the consequence with the name and the date, the optional note and Keep / Resign', async () => {
    stateful(AUNG, 2, json(200, { ...AUNG, warnings: [] }));
    const dialog = await openResign();
    expect(dialog.textContent).toContain(
      'Ko Aung will be signed out of every device now and their branch assignments end on 05/Oct/2026. Their bookings stay where they are.',
    );
    expect(within(dialog).getByRole('textbox', { name: 'Last day' }).getAttribute('value')).toBe(
      '05/Oct/2026',
    );
    expect(within(dialog).getByRole('textbox', { name: 'Note' }).getAttribute('maxlength')).toBe(
      '500',
    );
    expect(within(dialog).getByRole('button', { name: 'Keep' })).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Resign' })).toBeTruthy();
    expect(posts()).toHaveLength(0);
  });

  it('the consequence follows the Last day the person types', async () => {
    stateful(AUNG, 2, json(200, { ...AUNG, warnings: [] }));
    const dialog = await openResign();
    const lastDay = within(dialog).getByRole('textbox', { name: 'Last day' });
    fireEvent.change(lastDay, { target: { value: '31/10/2026' } });
    fireEvent.blur(lastDay);
    expect(dialog.textContent).toContain('their branch assignments end on 31/Oct/2026.');
  });

  it('Scenario: Resigning Ko Aung — the badge becomes Resigned and the dialog lists his five later bookings in order', async () => {
    stateful(
      AUNG,
      EmployeeStatus.RESIGNED,
      json(200, {
        ...AUNG,
        status: EmployeeStatus.RESIGNED,
        warnings: [{ code: 'future_bookings', items: FIVE }],
      }),
    );
    const dialog = await openResign();
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Note' }), {
      target: { value: 'Moved to Yangon' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Resign' }));
    const list = await screen.findByTestId('employee-future-bookings');
    expect(sentBody()).toStrictEqual({
      status: EmployeeStatus.RESIGNED,
      effective_date: '2026-10-05',
      reason: 'Moved to Yangon',
    });
    expect(list.textContent).toContain('These bookings still need another barber:');
    expect(
      within(list)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toStrictEqual([
      '08/Oct/2026 10:00 AM · Ma Su',
      '08/Oct/2026 2:00 PM · Ko Phyo',
      '09/Oct/2026 12:30 PM · Ma Su',
      '09/Oct/2026 1:00 PM · Ko Phyo',
      '12/Oct/2026 2:00 PM · Ma Su',
    ]);
    await waitFor(() =>
      expect(
        within(screen.getByTestId('employee-status-badge')).getByText('Resigned'),
      ).toBeTruthy(),
    );
    // Nothing is cancelled: no request but the one status change (the reads of the page aside).
    expect(posts()).toHaveLength(1);
    fireEvent.click(screen.getByTestId('employee-status-done'));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  });

  it('with no later booking the dialog closes after the request', async () => {
    stateful(
      AUNG,
      EmployeeStatus.INACTIVE,
      json(200, { ...AUNG, status: EmployeeStatus.INACTIVE, warnings: [] }),
    );
    renderPos(<EmployeeScreen id={AUNG.id} />, { me: PEOPLE.kyawZin });
    await screen.findByTestId('employee-header');
    menu();
    fireEvent.click(screen.getByTestId('employee-status-deactivate'));
    const dialog = await screen.findByRole('alertdialog', { name: 'Deactivate' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Deactivate' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(sentBody()).toStrictEqual({
      status: EmployeeStatus.INACTIVE,
      effective_date: '2026-10-05',
    });
    await waitFor(() =>
      expect(
        within(screen.getByTestId('employee-status-badge')).getByText('Inactive'),
      ).toBeTruthy(),
    );
  });

  it('Scenario: The only admin — 409 last_admin shows "You can\'t switch off the last company admin." inside the dialog and he stays Active', async () => {
    routeFetch(fetchMock, {
      [`GET /api/v1/employees/${AUNG.id}`]: json(200, AUNG),
      [`GET /api/v1/employees/${AUNG.id}/branches`]: json(200, { items: AUNG.branches }),
      [`POST /api/v1/employees/${AUNG.id}/status`]: json(409, problem(409, 'last_admin')),
    });
    const dialog = await openResign();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Resign' }));
    const alert = await within(dialog).findByRole('alert');
    expect(alert.textContent).toContain("You can't switch off the last company admin.");
    expect(screen.getByRole('alertdialog')).toBeTruthy();
    expect(within(screen.getByTestId('employee-status-badge')).getByText('Active')).toBeTruthy();
  });

  it('Keep closes the dialog and sends nothing', async () => {
    stateful(AUNG, 2, json(200, { ...AUNG, warnings: [] }));
    const dialog = await openResign();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Keep' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(posts()).toHaveLength(0);
  });
});
