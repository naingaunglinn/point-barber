// @vitest-environment jsdom
import { act, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { toast } from '@point/ui';

import { SUMMARIES } from '../../../../../test/branch-fixtures';
import { PEOPLE, employeeOf } from '../../../../../test/employee-fixtures';
import { renderPos, routeFetch } from '../../../../../test/pos-render';
import { json, problem } from '../../../../../test/render';

// add-employee-management task 9.5 — "The new-employee form creates the person and sends the invite" (AD-FORM-01
// … 05 · AD-FORM-09 · AD-FORM-13 · AD-TOAST-01 · D-AUTH-03 · design D12) and the page guard of /employees/new
// (AD-PERM-02): Ko Lin added at B3, the taken e-mail and code, Ma Hnin's one branch, the required fields, Zawgyi,
// the discard question and no request without `employee.create`.
const push = vi.hoisted(() => vi.fn());
const replace = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace, refresh: vi.fn() }),
  usePathname: () => '/employees/new',
  useSearchParams: () => new URLSearchParams(),
}));
const { NewEmployeeScreen } = await import('./new-employee-screen');

const CREATE = 'POST /api/v1/employees';
const BRANCHES = 'GET /api/v1/branches';
const KO_LIN = employeeOf({
  id: '0199a3f2-0000-7000-8003-00000000e010',
  employee_code: 'E010',
  name_mm: 'ကိုလင်း',
  name_en: 'Ko Lin',
  branches: [],
});
const ZAWGYI = 'ျမန္မာ';

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  push.mockReset();
  replace.mockReset();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  routeFetch(fetchMock, {
    [BRANCHES]: json(200, { items: [SUMMARIES.B1, SUMMARIES.B2, SUMMARIES.B3] }),
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function flush() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}
const withRoutes = (extra: Record<string, Parameters<typeof routeFetch>[1][string]>) =>
  routeFetch(fetchMock, {
    [BRANCHES]: json(200, { items: [SUMMARIES.B1, SUMMARIES.B2, SUMMARIES.B3] }),
    ...extra,
  });

const field = (member: string) => screen.getByTestId(`employee-field-${member}`);
const input = (member: string, nth = 0) =>
  within(field(member)).getAllByRole(member === 'internal_notes' ? 'textbox' : 'textbox')[
    nth
  ] as HTMLInputElement;
const messageOf = (element: HTMLElement) =>
  document.getElementById(element.getAttribute('aria-describedby')?.split(' ')[0] ?? '')
    ?.textContent;
const type = (element: HTMLElement, value: string) =>
  fireEvent.change(element, { target: { value } });
const requests = () =>
  fetchMock.mock.calls.map(([url, init]) => `${init?.method ?? 'GET'} ${String(url)}`);
const sentBody = () => {
  const call = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST');
  return JSON.parse(String(call?.[1]?.body)) as unknown;
};

/** Save as a person presses it: the focus moves to the button first, then the click. */
async function save() {
  const button = screen.getByTestId('employee-save');
  act(() => button.focus());
  fireEvent.click(button);
  await flush();
  await flush();
}

const boxOf = (code: string) => screen.findByTestId(`employee-branch-${code}`);

function fillLin() {
  type(input('email'), 'lin@point.test');
  type(input('name_mm', 0), 'ကိုလင်း');
  type(input('name_mm', 1), 'Ko Lin');
}

describe('New employee — the form', () => {
  it('has three titled sections, the asterisk on E-mail and Name (Myanmar) only, the code help text and the invite on', async () => {
    renderPos(<NewEmployeeScreen />, { me: PEOPLE.kyawZin });
    await boxOf('B3');
    const form = screen.getByTestId('employee-form');
    expect(
      within(form)
        .getAllByRole('heading', { level: 2 })
        .map((h) => h.textContent),
    ).toStrictEqual(['Employee', 'Login', 'Branches']);
    const marks = [...form.querySelectorAll('span')].filter(
      (span) => span.textContent === '*' && span.className.includes('text-destructive'),
    );
    expect(marks).toHaveLength(2);
    expect(field('email').contains(marks.find((m) => field('email').contains(m)) ?? null)).toBe(
      true,
    );
    expect(field('employee_code').textContent).toContain('Leave empty to give the next number.');
    expect(screen.getByTestId('employee-send-invite').getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('New employee');
  });

  it('Scenario: Ko Lin is added — the body, the toast "Employee added" and the new page', async () => {
    const toastSuccess = vi.spyOn(toast, 'success');
    withRoutes({ [CREATE]: json(201, KO_LIN) });
    renderPos(<NewEmployeeScreen />, { me: PEOPLE.kyawZin });
    fillLin();
    fireEvent.click(await boxOf('B3'));
    await save();
    expect(sentBody()).toStrictEqual({
      email: 'lin@point.test',
      name_mm: 'ကိုလင်း',
      name_en: 'Ko Lin',
      send_invite: true,
      branch_ids: [SUMMARIES.B3.id],
    });
    expect(toastSuccess).toHaveBeenCalledWith('Employee added');
    expect(replace).toHaveBeenCalledWith(`/employees/${KO_LIN.id}`);
  });

  it('a company-scope holder may tick no branch; the invite switch off is sent; a typed code, phone and notes too', async () => {
    withRoutes({ [CREATE]: json(201, KO_LIN) });
    renderPos(<NewEmployeeScreen />, { me: PEOPLE.kyawZin });
    await boxOf('B3');
    fillLin();
    type(input('employee_code'), 'PT0001');
    type(input('phone'), '09 400 000 112');
    type(input('internal_notes'), 'Starts Monday');
    fireEvent.click(screen.getByTestId('employee-send-invite'));
    await save();
    expect(sentBody()).toStrictEqual({
      email: 'lin@point.test',
      employee_code: 'PT0001',
      name_mm: 'ကိုလင်း',
      name_en: 'Ko Lin',
      phone: '09 400 000 112',
      internal_notes: 'Starts Monday',
      send_invite: false,
      branch_ids: [],
    });
  });

  it('Scenario: A taken e-mail — 409 under E-mail, the typed values kept', async () => {
    withRoutes({
      [CREATE]: json(409, problem(409, 'already_exists', { context: { field: 'email' } })),
    });
    renderPos(<NewEmployeeScreen />, { me: PEOPLE.kyawZin });
    await boxOf('B3');
    fillLin();
    type(input('email'), 'hnin@point.test');
    await save();
    expect(messageOf(input('email'))).toBe('This email is already used by another login.');
    expect(input('email').value).toBe('hnin@point.test');
    expect(input('name_mm', 0).value).toBe('ကိုလင်း');
    expect(push).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
  });

  it('a taken code — 409 under Code', async () => {
    withRoutes({
      [CREATE]: json(409, problem(409, 'already_exists', { context: { field: 'employee_code' } })),
    });
    renderPos(<NewEmployeeScreen />, { me: PEOPLE.kyawZin });
    await boxOf('B3');
    fillLin();
    type(input('employee_code'), 'E004');
    await save();
    expect(messageOf(input('employee_code'))).toBe('An employee with this code already exists.');
  });

  it('Scenario: A manager\'s branches — only B3 is offered and ticked; unticking shows "Choose at least one branch." and sends nothing', async () => {
    withRoutes({ [CREATE]: json(201, KO_LIN) });
    renderPos(<NewEmployeeScreen />, { me: PEOPLE.editor });
    const b3 = await boxOf('B3');
    expect(screen.queryByTestId('employee-branch-B1')).toBeNull();
    expect(screen.queryByTestId('employee-branch-B2')).toBeNull();
    await vi.waitFor(() => expect(b3.getAttribute('aria-checked')).toBe('true'));
    // The ticked branch is the form's own start: Cancel needs no question.
    fillLin();
    fireEvent.click(b3);
    await save();
    expect(within(field('branch_ids')).getByText('Choose at least one branch.')).toBeTruthy();
    expect(requests().filter((r) => r.startsWith('POST'))).toStrictEqual([]);
    fireEvent.click(b3);
    await save();
    expect(sentBody()).toMatchObject({ branch_ids: [SUMMARIES.B3.id] });
  });

  it('Scenario: Required fields — an empty Save shows required under Name (Myanmar) and E-mail, moves the focus to the first and sends nothing', async () => {
    renderPos(<NewEmployeeScreen />, { me: PEOPLE.kyawZin });
    await boxOf('B3');
    await save();
    expect(messageOf(input('email'))).toBe('This field is required.');
    expect(messageOf(input('name_mm', 0))).toBe('This field is required.');
    expect(document.activeElement).toBe(input('name_mm', 0));
    expect(requests().filter((r) => r.startsWith('POST'))).toStrictEqual([]);
  });

  it('Scenario: Zawgyi typed — the field shows the Unicode text and the note "Converted from Zawgyi to Unicode"', async () => {
    renderPos(<NewEmployeeScreen />, { me: PEOPLE.kyawZin });
    await boxOf('B3');
    const name = input('name_mm', 0);
    type(name, ZAWGYI);
    fireEvent.blur(name);
    expect(name.value).toBe('မြန်မာ');
    expect(
      screen.getByText('Converted from Zawgyi to Unicode. Please check the text.'),
    ).toBeTruthy();
  });

  it('Cancel with nothing typed goes back to the list; after typing it asks "Discard changes?"', async () => {
    renderPos(<NewEmployeeScreen />, { me: PEOPLE.kyawZin });
    await boxOf('B3');
    fireEvent.click(screen.getByTestId('employee-cancel'));
    expect(push).toHaveBeenCalledWith('/employees');
    push.mockReset();
    type(input('email'), 'lin@point.test');
    fireEvent.click(screen.getByTestId('employee-cancel'));
    const dialog = await screen.findByRole('alertdialog', { name: 'Discard changes?' });
    expect(push).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Discard' }));
    expect(replace).toHaveBeenCalledWith('/employees');
  });

  it('another refusal is the alert at the top and the input stays', async () => {
    withRoutes({ [CREATE]: json(500, problem(500, 'internal_error')) });
    renderPos(<NewEmployeeScreen />, { me: PEOPLE.kyawZin });
    await boxOf('B3');
    fillLin();
    await save();
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(input('email').value).toBe('lin@point.test');
  });

  it('Scenario: A Barber, or a Manager without employee.create — the forbidden page and no request', () => {
    for (const me of [PEOPLE.aung, PEOPLE.hnin]) {
      const { unmount } = renderPos(<NewEmployeeScreen />, { me });
      expect(screen.getByTestId('refused-page').textContent).toContain(
        "You don't have access to this page. Ask an admin if you need it.",
      );
      unmount();
    }
    expect(requests()).toStrictEqual([]);
  });
});
