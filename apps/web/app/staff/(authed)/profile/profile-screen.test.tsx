// @vitest-environment jsdom
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  EMPLOYEE_SELF_VIEW_OMITTED,
  ScopeType,
  employeeSelfViewSchema,
  type EmployeeDto,
} from '@point/shared';

import { SUMMARIES } from '../../../../test/branch-fixtures';
import { EMPLOYEE_IDS, PEOPLE, assignmentOf, employeeOf } from '../../../../test/employee-fixtures';
import { renderPos, routeFetch } from '../../../../test/pos-render';
import { json, problem } from '../../../../test/render';

// add-employee-management task 9.2 — "The top-bar name opens the signed-in user's own profile page" (AD-NAV-07
// v1.8 · P1.EMP.03 · owner EM5): Ko Aung sees his own record from the self view of `GET /v1/employees/{own id}` —
// name, code E004, e-mail, branch B3, role Barber [B3], status Active, the link My devices — with no notes, no
// Save and no editable field.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/profile',
  useSearchParams: () => new URLSearchParams(),
}));
const { ProfileScreen } = await import('./profile-screen');

const BARBER = {
  id: '0199a3f2-0000-7000-800c-000000000003',
  role: { id: '0199a3f2-0000-7000-800c-000000000010', name_mm: 'ဘာဘာ', name_en: 'Barber' },
  scope_type: ScopeType.BRANCHES,
  branch_ids: [SUMMARIES.B3.id],
  assigned_at: '2026-09-01T09:00:00+06:30',
  revoked_at: null,
};

/** The self view: the Employee without the two members the API leaves out (D6). */
const selfView = (overrides: Partial<EmployeeDto> = {}) =>
  employeeSelfViewSchema.parse(
    Object.fromEntries(
      Object.entries(employeeOf({ roles: [BARBER], ...overrides })).filter(
        ([key]) => !(EMPLOYEE_SELF_VIEW_OMITTED as readonly string[]).includes(key),
      ),
    ),
  );

const OWN = `GET /api/v1/employees/${EMPLOYEE_IDS.E004}`;
const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const text = (testId: string) => screen.getByTestId(testId).textContent;

describe('The own profile page', () => {
  it('Scenario: Ko Aung opens his profile — name, code, e-mail, branch, role with scope, status, My devices; no notes', async () => {
    routeFetch(fetchMock, { [OWN]: json(200, selfView({ phone: '09 400 000 004' })) });
    renderPos(<ProfileScreen />, { me: PEOPLE.aung });
    await screen.findByTestId('profile');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('My profile');
    expect(text('profile-name')).toBe('Ko Aung');
    expect(text('profile-code')).toBe('CodeE004');
    expect(text('profile-email')).toBe('Emailaung@point.test');
    expect(text('profile-phone')).toBe('Phone09 400 000 004');
    expect(text('profile-join-date')).toBe('Join date01/Sep/2026');
    expect(text('profile-branches')).toBe('BranchesB3');
    expect(text('profile-roles')).toBe('RolesBarber (Branches [B3])');
    expect(text('profile-status')).toBe('StatusActive');
    expect(text('profile-language')).toBe('LanguageEnglish');
    const link = screen.getByTestId('profile-devices-link');
    expect([link.textContent, link.getAttribute('href')]).toStrictEqual([
      'My devices',
      '/me/devices',
    ]);
    expect(screen.queryByText(/notes/i)).toBeNull();
  });

  it('Scenario: Not an admin screen — no Save button and no editable field', async () => {
    routeFetch(fetchMock, { [OWN]: json(200, selfView()) });
    renderPos(<ProfileScreen />, { me: PEOPLE.aung });
    await screen.findByTestId('profile');
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    expect(screen.queryAllByRole('textbox')).toHaveLength(0);
    expect(screen.queryAllByRole('combobox')).toHaveLength(0);
    expect(screen.queryByRole('switch')).toBeNull();
  });

  it('asks for the own employee only, with no permission needed (Ko Aung holds no employee code)', async () => {
    routeFetch(fetchMock, { [OWN]: json(200, selfView()) });
    renderPos(<ProfileScreen />, { me: PEOPLE.aung });
    await screen.findByTestId('profile');
    // `/me` is the session's own query; the only employee read is the user's own record.
    expect(
      fetchMock.mock.calls.map(([url]) => String(url)).filter((url) => url.includes('/employees')),
    ).toStrictEqual([`/api/v1/employees/${EMPLOYEE_IDS.E004}`]);
  });

  it('a company-scope role, a revoked role left out, an ended assignment left out, dashes for empty values', async () => {
    const admin = {
      ...BARBER,
      id: '0199a3f2-0000-7000-800c-000000000004',
      role: { ...BARBER.role, name_en: 'Admin' },
      scope_type: ScopeType.COMPANY,
      branch_ids: [],
    };
    const revoked = {
      ...BARBER,
      id: '0199a3f2-0000-7000-800c-000000000005',
      role: { ...BARBER.role, name_en: 'Old role' },
      revoked_at: '2026-09-15T09:00:00+06:30',
    };
    routeFetch(fetchMock, {
      [OWN]: json(
        200,
        selfView({
          roles: [admin, revoked],
          join_date: null,
          branches: [assignmentOf(SUMMARIES.B3, { to: '2026-09-30' })],
        }),
      ),
    });
    renderPos(<ProfileScreen />, { me: PEOPLE.aung });
    await screen.findByTestId('profile');
    expect(text('profile-roles')).toBe('RolesAdmin (Company)');
    expect(text('profile-branches')).toBe('Branches–');
    expect(text('profile-join-date')).toBe('Join date–');
    expect(text('profile-phone')).toBe('Phone–');
  });

  it('follows the account language: Myanmar labels in the Myanmar UI, and the language the account has saved', async () => {
    routeFetch(fetchMock, {
      [OWN]: json(200, selfView({ user: { ...employeeOf().user, ui_language: 1 } })),
    });
    renderPos(<ProfileScreen />, { me: PEOPLE.aung, locale: 'my' });
    await screen.findByTestId('profile');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('ကျွန်ုပ်၏ profile');
    expect(text('profile-name')).toBe('ကိုအောင်');
    expect(within(screen.getByTestId('profile-language')).getByText('မြန်မာ')).toBeTruthy();
  });

  it('a failed load shows the error state with Retry', async () => {
    let answer = json(500, problem(500, 'internal_error'));
    routeFetch(fetchMock, { [OWN]: () => answer });
    renderPos(<ProfileScreen />, { me: PEOPLE.aung });
    const retry = await screen.findByRole('button', { name: 'Retry' });
    answer = json(200, selfView());
    fireEvent.click(retry);
    await screen.findByTestId('profile');
  });
});
