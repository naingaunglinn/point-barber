// @vitest-environment jsdom
import { cleanup, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { EmployeeStatus } from '@point/shared';

import { SUMMARIES } from '../../../../../test/branch-fixtures';
import { DOCUMENT_IDS, documentOf } from '../../../../../test/document-fixtures';
import {
  EMPLOYEE_IDS,
  PEOPLE,
  assignmentOf,
  employeeOf,
} from '../../../../../test/employee-fixtures';
import { renderPos, routeFetch } from '../../../../../test/pos-render';
import { meOf } from '../../../../../test/pos-fixtures';
import { json } from '../../../../../test/render';
import { mockViewport } from '../../../../../test/viewport';

// add-employee-documents task 5.4 — spec "The employee page gets a Documents tab, visible only to a
// company-scope holder of employee.documents" (AD-EMP-02 · D-EMP-03 · owner F11 · AD-PERM-02 · AD-PERM-03 ·
// ADR-012 A1-1): Documents is tab 7, between Branches and Access, for a company-scope holder only; a Manager,
// a branch-scope holder and a Barber do not see it and `?tab=documents` falls back to Profile; a RESIGNED
// employee has it; a second registration of the key throws.
const search = vi.hoisted(() => ({ current: '' }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/employees/x',
  useSearchParams: () => new URLSearchParams(search.current),
}));
const { EmployeeScreen } = await import('./employee-screen');
const { registerEmployeeTab } = await import('../../../../../lib/employees/registry');

const AUNG = employeeOf();
const MIN_RESIGNED = employeeOf({
  id: EMPLOYEE_IDS.E005,
  employee_code: 'E005',
  name_mm: 'ကိုမင်း',
  name_en: 'Ko Min',
  status: EmployeeStatus.RESIGNED,
  branches: [assignmentOf(SUMMARIES.B3, { to: '2026-09-30' })],
});

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  mockViewport(1280);
  search.current = '';
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

const requests = () =>
  fetchMock.mock.calls.map(([url, init]) => `${init?.method ?? 'GET'} ${String(url)}`);
const tabNames = () => screen.getAllByRole('tab').map((tab) => tab.textContent);
const routes = (employee: ReturnType<typeof employeeOf>) => ({
  'GET /api/v1/me': json(200, meOf()),
  [`GET /api/v1/employees/${employee.id}`]: json(200, employee),
  [`GET /api/v1/employees/${employee.id}/branches`]: json(200, { items: employee.branches }),
  [`GET /api/v1/employees/${employee.id}/documents`]: json(200, {
    items: [documentOf({ entity_id: employee.id })],
  }),
  [`GET /api/v1/employees/${employee.id}/sessions`]: json(200, { items: [] }),
});

describe('add-employee-documents · organization · The Documents tab', () => {
  it('Scenario: The Admin sees it — tab 7, after Branches and before Access, and selected by the address', async () => {
    search.current = 'tab=documents';
    routeFetch(fetchMock, routes(AUNG));
    renderPos(<EmployeeScreen id={AUNG.id} />, { me: PEOPLE.documents });
    await screen.findByTestId('employee-header');
    expect(tabNames()).toStrictEqual(['Profile', 'Branches', 'Documents', 'Access']);
    expect(screen.getByTestId('employee-tab-documents').getAttribute('aria-selected')).toBe('true');
    await screen.findByTestId(`document-row-${DOCUMENT_IDS.NRC}`);
    expect(requests()).toContain(`GET /api/v1/employees/${AUNG.id}/documents`);
  });

  it('Scenario: A Manager does not — no Documents tab, and ?tab=documents shows Profile', async () => {
    search.current = 'tab=documents';
    routeFetch(fetchMock, routes(AUNG));
    renderPos(<EmployeeScreen id={AUNG.id} />, { me: PEOPLE.hnin });
    await screen.findByTestId('employee-header');
    expect(tabNames()).not.toContain('Documents');
    expect(screen.queryByTestId('employee-tab-documents')).toBeNull();
    expect(screen.getByTestId('employee-tab-profile').getAttribute('aria-selected')).toBe('true');
    expect(requests().some((request) => request.endsWith('/documents'))).toBe(false);
  });

  it('Scenario: Branch scope does not — "Document viewer" at B3 sees no Documents tab', async () => {
    search.current = 'tab=documents';
    routeFetch(fetchMock, routes(AUNG));
    renderPos(<EmployeeScreen id={AUNG.id} />, { me: PEOPLE.viewerB3 });
    await screen.findByTestId('employee-header');
    expect(screen.queryByTestId('employee-tab-documents')).toBeNull();
    expect(screen.getByTestId('employee-tab-profile').getAttribute('aria-selected')).toBe('true');
    expect(requests().some((request) => request.endsWith('/documents'))).toBe(false);
  });

  it('Scenario: A resigned employee — the tab is shown and lists the documents', async () => {
    search.current = 'tab=documents';
    routeFetch(fetchMock, routes(MIN_RESIGNED));
    renderPos(<EmployeeScreen id={MIN_RESIGNED.id} />, { me: PEOPLE.documents });
    await screen.findByTestId('employee-header');
    expect(screen.getByTestId('employee-tab-documents')).toBeTruthy();
    await screen.findByTestId(`document-row-${DOCUMENT_IDS.NRC}`);
  });

  it('Scenario: A duplicate key — a second registration of "documents" throws', () => {
    expect(() =>
      registerEmployeeTab({
        key: 'documents',
        labelKey: 'employee.tab.documents',
        order: 7,
        visible: () => true,
        content: () => null,
      }),
    ).toThrow('"documents" is registered twice');
  });
});
