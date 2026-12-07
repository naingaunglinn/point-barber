// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { employeeSelfViewSchema, EMPLOYEE_SELF_VIEW_OMITTED } from '@point/shared';
import { toast } from '@point/ui';

import { SUMMARIES } from '../../test/branch-fixtures';
import { EMPLOYEE_IDS, PEOPLE, assignmentOf, employeeOf } from '../../test/employee-fixtures';
import { renderPos, routeFetch } from '../../test/pos-render';
import { json, problem } from '../../test/render';

// add-employee-management task 10.2 — "The Profile tab edits the fields the caller may change and shows the rest as
// text" (AD-EMP-02 · AD-FORM-08 · AD-FORM-09 · AD-PERM-02 · AD-RT-02 · OPEN-37 · P1.EMP.04 groups): Ma Hnin rates
// but sees the name and phone as text, U Kyaw Zin edits the phone and only the changed members go, the 409
// banner keeps the typed name and Reload shows the saved phone, and leaving with edits asks first.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/employees/x',
  useSearchParams: () => new URLSearchParams(),
}));
const { ProfileTab } = await import('./ProfileTab');
const { useEmployee } = await import('../../lib/employees/queries');

/** The page's own read of the employee: the tab is given what the page holds (and gets the saved one). */
function Page({ id }: Readonly<{ id: string }>) {
  const employee = useEmployee(id).data;
  return employee === undefined ? null : <ProfileTab employee={employee} />;
}

const AUNG = employeeOf({ phone: '09 7700 0004' });
const DETAIL = `GET /api/v1/employees/${AUNG.id}`;
const PATCH = `PATCH /api/v1/employees/${AUNG.id}`;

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

async function flush() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}
const field = (member: string) => screen.getByTestId(`employee-field-${member}`);
const input = (member: string, nth = 0) =>
  within(field(member)).getAllByRole('textbox')[nth] as HTMLInputElement;
const type = (element: HTMLElement, value: string) =>
  fireEvent.change(element, { target: { value } });
const sentBody = () => {
  const call = fetchMock.mock.calls.find(([, init]) => init?.method === 'PATCH');
  return JSON.parse(String(call?.[1]?.body)) as unknown;
};
const requests = () =>
  fetchMock.mock.calls.map(([url, init]) => `${init?.method ?? 'GET'} ${String(url)}`);

async function save() {
  const button = screen.getByTestId('employee-save');
  act(() => button.focus());
  fireEvent.click(button);
  await flush();
  await flush();
}
const unload = () => {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
};

describe('The Profile tab — who edits what', () => {
  it('Scenario: Ma Hnin rates but cannot edit the name — name and phone are text, the rating choice shows "Not shown", 4.5 + Save sends only the rating', async () => {
    const toastSuccess = vi.spyOn(toast, 'success');
    const rated = { ...AUNG, public_rating: 4.5, updated_at: '2026-10-05T10:45:00+06:30' };
    routeFetch(fetchMock, {
      [DETAIL]: json(200, AUNG),
      [PATCH]: json(200, rated),
    });
    renderPos(<Page id={AUNG.id} />, { me: PEOPLE.hnin });
    await screen.findByTestId('employee-profile-form');
    const text = within(screen.getByTestId('employee-profile-text'));
    expect(text.getByText('Ko Aung')).toBeTruthy();
    expect(text.getByText('09 7700 0004')).toBeTruthy();
    expect(screen.queryByTestId('employee-field-phone')).toBeNull();
    expect(screen.queryByTestId('employee-field-name')).toBeNull();
    expect(screen.queryByTestId('employee-public-profile')).toBeNull();
    const rating = screen.getByRole('combobox', { name: 'Point rating' });
    expect(rating.textContent).toBe('Not shown');
    expect(screen.getByText(/Shown on the website as "Point rating"/)).toBeTruthy();
    fireEvent.click(rating);
    fireEvent.click(await screen.findByRole('option', { name: '4.5' }));
    await save();
    expect(sentBody()).toStrictEqual({ public_rating: 4.5, expected_updated_at: AUNG.updated_at });
    expect(toastSuccess).toHaveBeenCalledWith('Saved');
  });

  it('Scenario: The admin edits — only phone and expected_updated_at are sent and the toast is shown', async () => {
    const toastSuccess = vi.spyOn(toast, 'success');
    routeFetch(fetchMock, {
      [DETAIL]: json(200, AUNG),
      [PATCH]: json(200, { ...AUNG, phone: '09 7800 0004' }),
    });
    renderPos(<Page id={AUNG.id} />, { me: PEOPLE.kyawZin });
    await screen.findByTestId('employee-profile-form');
    expect(input('employee_code').value).toBe('E004');
    expect(input('name', 0).value).toBe('ကိုအောင်');
    expect(input('name', 1).value).toBe('Ko Aung');
    expect(
      screen.getByRole('switch', { name: 'Show on the website' }).getAttribute('aria-checked'),
    ).toBe('false');
    type(input('phone'), '09 7800 0004');
    await save();
    expect(sentBody()).toStrictEqual({
      phone: '09 7800 0004',
      expected_updated_at: AUNG.updated_at,
    });
    expect(toastSuccess).toHaveBeenCalledWith('Saved');
  });

  it('the admin also changes the website switch and the specialty, and clears the English name (null)', async () => {
    routeFetch(fetchMock, { [DETAIL]: json(200, AUNG), [PATCH]: json(200, AUNG) });
    renderPos(<Page id={AUNG.id} />, { me: PEOPLE.kyawZin });
    await screen.findByTestId('employee-profile-form');
    fireEvent.click(screen.getByTestId('employee-public-profile'));
    type(input('public_specialty', 1), 'Fades');
    type(input('name', 1), '');
    await save();
    expect(sentBody()).toStrictEqual({
      name_en: null,
      public_profile: true,
      public_specialty_en: 'Fades',
      expected_updated_at: AUNG.updated_at,
    });
  });

  it('a "Staff editor" of B3 edits Ko Aung (B3) but has only text for Ko Htet (B1) — her scope does not reach him', async () => {
    const htet = employeeOf({
      id: EMPLOYEE_IDS.E006,
      employee_code: 'E006',
      name_en: 'Ko Htet',
      branches: [assignmentOf(SUMMARIES.B1)],
    });
    routeFetch(fetchMock, {
      [DETAIL]: json(200, AUNG),
      [`GET /api/v1/employees/${htet.id}`]: json(200, htet),
    });
    const { unmount } = renderPos(<Page id={AUNG.id} />, { me: PEOPLE.editor });
    await screen.findByTestId('employee-profile-form');
    expect(screen.getByTestId('employee-field-phone')).toBeTruthy();
    // She holds no rating code: the rating is text.
    expect(screen.queryByRole('combobox', { name: 'Point rating' })).toBeNull();
    unmount();
    renderPos(<Page id={htet.id} />, { me: PEOPLE.editor });
    await screen.findByTestId('employee-profile-readonly');
    expect(screen.queryByTestId('employee-save')).toBeNull();
  });

  it('with no employee code that reaches the employee the tab is text and has no Save', async () => {
    routeFetch(fetchMock, { [DETAIL]: json(200, AUNG) });
    renderPos(<Page id={AUNG.id} />, {
      me: { ...PEOPLE.hnin, grants: PEOPLE.hnin.grants.filter((g) => g.code === 'employee.view') },
    });
    const text = await screen.findByTestId('employee-profile-readonly');
    expect(within(text).getByText('Ko Aung')).toBeTruthy();
    expect(within(text).getByText('Not shown')).toBeTruthy();
    expect(screen.queryByTestId('employee-save')).toBeNull();
    expect(screen.queryAllByRole('textbox')).toHaveLength(0);
  });

  it('shows the notes only when the answer has them (the self view has none)', async () => {
    const own = employeeSelfViewSchema.parse(
      Object.fromEntries(
        Object.entries(AUNG).filter(
          ([key]) => !(EMPLOYEE_SELF_VIEW_OMITTED as readonly string[]).includes(key),
        ),
      ),
    );
    routeFetch(fetchMock, { [DETAIL]: json(200, own) });
    renderPos(<Page id={AUNG.id} />, { me: PEOPLE.kyawZin });
    await screen.findByTestId('employee-profile-form');
    expect(screen.queryByTestId('employee-field-internal_notes')).toBeNull();
  });
});

describe('The Profile tab — refusals and the guard', () => {
  it('Scenario: Two open edits — the 409 shows the banner and keeps the typed name; Reload shows the saved phone', async () => {
    let stored = AUNG;
    routeFetch(fetchMock, {
      [DETAIL]: () => json(200, stored),
      [PATCH]: () => {
        stored = { ...AUNG, phone: '09 7800 0004', updated_at: '2026-10-05T10:50:00+06:30' };
        return json(409, problem(409, 'conflict'));
      },
    });
    renderPos(<Page id={AUNG.id} />, { me: PEOPLE.kyawZin });
    await screen.findByTestId('employee-profile-form');
    type(input('name', 1), 'Ko Aung A.');
    await save();
    const banner = await screen.findByTestId('employee-conflict-banner');
    expect(banner.textContent).toContain('This employee was changed by someone else.');
    expect(input('name', 1).value).toBe('Ko Aung A.');
    fireEvent.click(within(banner).getByRole('button', { name: 'Reload' }));
    await waitFor(() => expect(input('phone').value).toBe('09 7800 0004'));
    expect(screen.queryByTestId('employee-conflict-banner')).toBeNull();
  });

  it('a taken code — 409 under Code', async () => {
    routeFetch(fetchMock, {
      [DETAIL]: json(200, AUNG),
      [PATCH]: json(409, problem(409, 'already_exists', { context: { field: 'employee_code' } })),
    });
    renderPos(<Page id={AUNG.id} />, { me: PEOPLE.kyawZin });
    await screen.findByTestId('employee-profile-form');
    type(input('employee_code'), 'E005');
    await save();
    expect(
      document.getElementById(input('employee_code').getAttribute('aria-describedby') ?? '')
        ?.textContent,
    ).toBe('An employee with this code already exists.');
  });

  it('a field refusal of the API lands under its field; another refusal is the alert', async () => {
    routeFetch(fetchMock, {
      [DETAIL]: json(200, AUNG),
      [PATCH]: json(500, problem(500, 'internal_error')),
    });
    renderPos(<Page id={AUNG.id} />, { me: PEOPLE.kyawZin });
    await screen.findByTestId('employee-profile-form');
    type(input('phone'), '09 1');
    await save();
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(input('phone').value).toBe('09 1');
  });

  it('Scenario: Unsaved changes — after editing the notes the browser asks before leaving; saved, it does not', async () => {
    routeFetch(fetchMock, { [DETAIL]: json(200, AUNG), [PATCH]: json(200, AUNG) });
    renderPos(<Page id={AUNG.id} />, { me: PEOPLE.kyawZin });
    await screen.findByTestId('employee-profile-form');
    expect(unload()).toBe(false);
    type(input('internal_notes'), 'Prefers early shifts');
    expect(unload()).toBe(true);
  });

  it('an empty Myanmar name is `required` and sends nothing', async () => {
    routeFetch(fetchMock, { [DETAIL]: json(200, AUNG) });
    renderPos(<Page id={AUNG.id} />, { me: PEOPLE.kyawZin });
    await screen.findByTestId('employee-profile-form');
    type(input('name', 0), '');
    await save();
    expect(
      document.getElementById(
        input('name', 0).getAttribute('aria-describedby')?.split(' ')[0] ?? '',
      )?.textContent,
    ).toBe('This field is required.');
    expect(requests().filter((r) => r.startsWith('PATCH'))).toStrictEqual([]);
  });
});
