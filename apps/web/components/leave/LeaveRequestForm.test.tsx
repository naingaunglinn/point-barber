// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type Leave, LeaveStatus } from '@point/shared';

import { LEAVE_PEOPLE, LEAVES, PICKABLE, EMPLOYEES, leaveOf } from '../../test/leave-fixtures';
import { TYPES } from '../../test/leave-type-fixtures';
import { IDS, meOf } from '../../test/pos-fixtures';
import { renderPos, routeFetch } from '../../test/pos-render';
import { json, problem } from '../../test/render';
import { mockViewport } from '../../test/viewport';

// add-leave-requests task 6.3 — leave "My leave and the request form" (AD-LV-01 · AD-FORM-14 · AD-FORM-15 ·
// owner LR5 · design D10): the ACTIVE types in order, half days disabled across two dates, the labels of the
// halves with the cut-off of the company setting (13:00 → "1:00 PM", 12:00 when set), the notice, the date
// minimum today − 7, the server's field errors and the alert of `leave_overlap` with the input kept, the
// on-behalf *Employee* picker and the edit with `expected_updated_at`.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/me/leave',
  useSearchParams: () => new URLSearchParams(),
}));
const { LeaveRequestForm } = await import('./LeaveRequestForm');

const TYPES_PATH = 'GET /api/v1/leave-types?status=1';
const PEOPLE_PATH = `GET /api/v1/employees/pickable?date=2026-10-05&branch_id=${IDS.B3}`;
const fetchMock = vi.fn<typeof fetch>();
const onClose = vi.fn<() => void>();
beforeEach(() => {
  fetchMock.mockReset();
  onClose.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  mockViewport(1280);
});
afterEach(() => {
  // Unmount first: `useMinWidth` calls `window.matchMedia` in every passive effect, and a render still pending here
  // must not meet the stub already removed (CI: "matchMedia is not a function").
  cleanup();
  vi.unstubAllGlobals();
});

const answers = (routes: Parameters<typeof routeFetch>[1] = {}) =>
  routeFetch(fetchMock, {
    [TYPES_PATH]: json(200, { items: [TYPES.paid, TYPES.sick, TYPES.unpaid, TYPES.training] }),
    [PEOPLE_PATH]: json(200, { items: PICKABLE }),
    ...routes,
  });
const sent = (method: string, path: string) => {
  const call = fetchMock.mock.calls.find(
    ([url, init]) => String(url) === path && init?.method === method,
  );
  return call === undefined ? undefined : (JSON.parse(String(call[1]?.body)) as unknown);
};
const type = (name: RegExp | string, text: string) => {
  const field = screen.getByRole('textbox', { name });
  fireEvent.change(field, { target: { value: text } });
  fireEvent.blur(field);
};
const pick = async (id: string) => fireEvent.click(await screen.findByTestId(`leave-type-${id}`));

describe('add-leave-requests · leave · The request form', () => {
  it('Scenario: Ko Aung opens the form — the ACTIVE types in order, the halves with the cut-off, the notice, no Employee', async () => {
    answers();
    renderPos(<LeaveRequestForm onClose={onClose} />, { me: LEAVE_PEOPLE.aung });
    await screen.findByTestId(`leave-type-${TYPES.paid.id}`);
    const group = screen.getByTestId('leave-field-leave_type_id');
    expect(
      within(group)
        .getAllByRole('radio')
        .map((radio) => radio.getAttribute('data-testid')),
    ).toStrictEqual([
      `leave-type-${TYPES.paid.id}`,
      `leave-type-${TYPES.sick.id}`,
      `leave-type-${TYPES.unpaid.id}`,
      `leave-type-${TYPES.training.id}`,
    ]);
    expect(screen.getByRole('radio', { name: 'Morning (until 1:00 PM)' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Afternoon (from 1:00 PM)' })).toBeTruthy();
    expect(screen.getByTestId('leave-blocks-bookings').textContent).toBe(
      'Pending leave already blocks bookings.',
    );
    expect(screen.queryByTestId('leave-field-employee_id')).toBeNull();
    expect(fetchMock.mock.calls.map(([url]) => String(url))).not.toContain(
      expect.stringContaining('/employees/pickable'),
    );
  });

  it('Scenario: the cut-off setting at 12:00 — the halves read 12:00 PM', async () => {
    answers();
    renderPos(<LeaveRequestForm onClose={onClose} />, {
      me: meOf({ ...LEAVE_PEOPLE.aung, settings: { 'leave.half_day_cutoff_time': '12:00' } }),
    });
    expect(await screen.findByRole('radio', { name: 'Morning (until 12:00 PM)' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Afternoon (from 12:00 PM)' })).toBeTruthy();
  });

  it('Scenario: two dates — the half days are disabled and the whole day is chosen', async () => {
    answers();
    renderPos(<LeaveRequestForm onClose={onClose} />, { me: LEAVE_PEOPLE.aung });
    await screen.findByTestId(`leave-type-${TYPES.paid.id}`);
    type(/^Start date/, '08/10/2026');
    fireEvent.click(screen.getByTestId('leave-portion-morning'));
    expect(screen.getByTestId('leave-portion-morning').getAttribute('aria-checked')).toBe('true');
    type(/^End date/, '09/10/2026');
    await waitFor(() =>
      expect(screen.getByTestId('leave-portion-morning').hasAttribute('disabled')).toBe(true),
    );
    expect(screen.getByTestId('leave-portion-afternoon').hasAttribute('disabled')).toBe(true);
    expect(screen.getByTestId('leave-portion-full').getAttribute('aria-checked')).toBe('true');
    expect(screen.getByTestId('leave-portion-hint').textContent).toBe(
      'Half days are for a single date.',
    );
  });

  it('Scenario: the date minimum is today − 7 — 27/Sep is refused by the field, 28/Sep is taken', async () => {
    answers();
    renderPos(<LeaveRequestForm onClose={onClose} />, { me: LEAVE_PEOPLE.aung });
    await screen.findByTestId(`leave-type-${TYPES.paid.id}`);
    type(/^Start date/, '27/09/2026');
    expect(await screen.findByText('Enter a valid date, for example 05/Oct/2026.')).toBeTruthy();
    type(/^Start date/, '28/09/2026');
    expect((screen.getByRole('textbox', { name: /^Start date/ }) as HTMLInputElement).value).toBe(
      '28/Sep/2026',
    );
    // The end opens on the same day (AD-FORM-15).
    expect((screen.getByRole('textbox', { name: /^End date/ }) as HTMLInputElement).value).toBe(
      '28/Sep/2026',
    );
  });

  it('Scenario: Ko Aung requests Paid leave for 08/Oct — the body, then the form closes', async () => {
    answers({ 'POST /api/v1/leaves': json(201, LEAVES.aung) });
    renderPos(<LeaveRequestForm onClose={onClose} />, { me: LEAVE_PEOPLE.aung });
    await pick(TYPES.paid.id);
    type(/^Start date/, '08/10/2026');
    fireEvent.change(screen.getByRole('textbox', { name: /^Reason/ }), {
      target: { value: 'Family event' },
    });
    fireEvent.click(screen.getByTestId('leave-submit'));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(sent('POST', '/api/v1/leaves')).toStrictEqual({
      leave_type_id: TYPES.paid.id,
      start_date: '2026-10-08',
      end_date: '2026-10-08',
      day_portion: 1,
      reason: 'Family event',
    });
  });

  it('Scenario: nothing chosen — the fields say they are required and no request is made', async () => {
    answers();
    renderPos(<LeaveRequestForm onClose={onClose} />, { me: LEAVE_PEOPLE.aung });
    await screen.findByTestId(`leave-type-${TYPES.paid.id}`);
    fireEvent.click(screen.getByTestId('leave-submit'));
    await waitFor(() =>
      expect(
        within(screen.getByTestId('leave-field-start_date')).getByText('This field is required.'),
      ).toBeTruthy(),
    );
    expect(
      within(screen.getByTestId('leave-field-leave_type_id')).getByText('This field is required.'),
    ).toBeTruthy();
    expect(sent('POST', '/api/v1/leaves')).toBeUndefined();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('Scenario: the afternoon of a day already off — the overlap message at the top, the input kept', async () => {
    answers({ 'POST /api/v1/leaves': json(409, problem(409, 'leave_overlap')) });
    renderPos(<LeaveRequestForm onClose={onClose} />, { me: LEAVE_PEOPLE.aung });
    await pick(TYPES.paid.id);
    type(/^Start date/, '08/10/2026');
    fireEvent.click(screen.getByTestId('leave-portion-afternoon'));
    fireEvent.click(screen.getByTestId('leave-submit'));
    const alert = await screen.findByTestId('leave-alert');
    expect(alert.textContent).toContain('This leave overlaps another leave of the same person.');
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByTestId('leave-portion-afternoon').getAttribute('aria-checked')).toBe('true');
    expect((screen.getByRole('textbox', { name: /^Start date/ }) as HTMLInputElement).value).toBe(
      '08/Oct/2026',
    );
  });

  it('Scenario: the server names a field — the message sits under it', async () => {
    answers({
      'POST /api/v1/leaves': json(
        400,
        problem(400, 'validation', {
          errors: [{ field: 'reason', code: 'too_big', params: { maximum: 1000 } }],
        }),
      ),
    });
    renderPos(<LeaveRequestForm onClose={onClose} />, { me: LEAVE_PEOPLE.aung });
    await pick(TYPES.paid.id);
    type(/^Start date/, '08/10/2026');
    fireEvent.click(screen.getByTestId('leave-submit'));
    await waitFor(() =>
      expect(
        within(screen.getByTestId('leave-field-reason')).getByText(/maximum 1,?000/),
      ).toBeTruthy(),
    );
    expect(screen.queryByTestId('leave-alert')).toBeNull();
  });

  it('Scenario: Ma Hnin requests for Ko Min — the Employee picker is required, then the body names him', async () => {
    answers({ 'POST /api/v1/leaves': json(201, LEAVES.min) });
    renderPos(<LeaveRequestForm onBehalf onClose={onClose} />, { me: LEAVE_PEOPLE.hnin });
    await pick(TYPES.sick.id);
    type(/^Start date/, '12/10/2026');
    fireEvent.click(screen.getByTestId('leave-submit'));
    await waitFor(() =>
      expect(
        within(screen.getByTestId('leave-field-employee_id')).getByText('This field is required.'),
      ).toBeTruthy(),
    );
    expect(sent('POST', '/api/v1/leaves')).toBeUndefined();
    fireEvent.click(await screen.findByTestId(`leave-employee-${EMPLOYEES.min}`));
    fireEvent.click(screen.getByTestId('leave-submit'));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(sent('POST', '/api/v1/leaves')).toStrictEqual({
      employee_id: EMPLOYEES.min,
      leave_type_id: TYPES.sick.id,
      start_date: '2026-10-12',
      end_date: '2026-10-12',
      day_portion: 1,
    });
    expect(
      within(screen.getByTestId('leave-field-employee_id')).getAllByRole('radio'),
    ).toHaveLength(2);
  });

  it('Scenario: an edit sends only the changed members and expected_updated_at; a stale edit offers Reload', async () => {
    const stored: Leave = LEAVES.aung;
    const fresh = leaveOf(stored.id, 'aung', 'paid', {
      reason: 'Moved',
      updated_at: '2026-10-05T09:30:00.000+06:30',
    });
    answers({
      [`PATCH /api/v1/leaves/${stored.id}`]: json(409, problem(409, 'conflict')),
    });
    const onReload = vi.fn(() => Promise.resolve(fresh));
    renderPos(<LeaveRequestForm leave={stored} onClose={onClose} onReload={onReload} />, {
      me: LEAVE_PEOPLE.aung,
    });
    fireEvent.change(await screen.findByRole('textbox', { name: /^Reason/ }), {
      target: { value: 'Family event' },
    });
    fireEvent.click(screen.getByTestId('leave-submit'));
    expect(await screen.findByTestId('leave-conflict')).toBeTruthy();
    expect(sent('PATCH', `/api/v1/leaves/${stored.id}`)).toStrictEqual({
      reason: 'Family event',
      expected_updated_at: stored.updated_at,
    });
    fireEvent.click(screen.getByTestId('leave-reload'));
    await waitFor(() => expect(onReload).toHaveBeenCalled());
    await waitFor(() =>
      expect((screen.getByRole('textbox', { name: /^Reason/ }) as HTMLTextAreaElement).value).toBe(
        'Moved',
      ),
    );
    expect(screen.queryByTestId('leave-conflict')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('an edit that keeps an INACTIVE type shows it; an unchanged edit sends nothing', async () => {
    const old = leaveOf('0199a3f2-0000-7000-8020-0000000000a1', 'aung', 'training', {
      status: LeaveStatus.PENDING,
    });
    answers({
      [TYPES_PATH]: json(200, { items: [TYPES.paid, TYPES.sick] }),
    });
    renderPos(<LeaveRequestForm leave={old} onClose={onClose} />, { me: LEAVE_PEOPLE.aung });
    expect(await screen.findByTestId(`leave-type-${TYPES.training.id}`)).toBeTruthy();
    fireEvent.click(screen.getByTestId('leave-submit'));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(sent('PATCH', `/api/v1/leaves/${old.id}`)).toBeUndefined();
  });
});
